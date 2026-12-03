# Supabase / PostgreSQL database contract

Este directorio contiene tres migraciones para Supabase PostgreSQL: el esquema
inicial con seguridad RLS, reservas públicas y el flujo de identidad/control
del paciente. No incluye filas de demostración, claves, URL de proyecto ni
credenciales. Aplicar el SQL con un operador autorizado; no se ha hecho
deployment ni se ha probado una conexión remota.

## Aplicación

En una base nueva, ejecuta en este orden `migrations/20261203143000_initial_schema.sql`,
`migrations/20261203152300_guest_booking.sql` y
`migrations/20261203164500_patient_identity_and_control.sql`. Si las dos
primeras ya están aplicadas, ejecuta solamente la tercera. Requiere PostgreSQL
13+ y el esquema `auth` de Supabase. Aprovisiona la clínica y su primer miembro
`admin` fuera del cliente, por ejemplo con `scripts/provision-user.mjs`. Usa
`SUPABASE_SECRET_KEY` solo en el entorno local confiable para tareas
administrativas; nunca la incluyas en el frontend. El RPC de roles no crea ni
concede miembros admin.

La pantalla `/equipo/personal` usa la Edge Function
`functions/manage-staff/index.ts` para crear cuentas Auth y activar/desactivar
miembros. Despliega la función en el mismo proyecto Supabase antes de usar esa
pantalla. Verifica una sesión autenticada y el rol admin activo en la clínica;
solo permite crear auxiliares/fisioterapeutas y no entrega claves de servidor
al navegador. Las claves de API las lee de los secretos que Supabase inyecta al
runtime de Edge Functions.

## Contrato de tablas

- `clinics`: organización, zona horaria IANA y versión de política; la segunda
  migración añade `public_booking_enabled` y `privacy_policy_url` HTTPS.
- `profiles`: datos básicos del usuario autenticado; se crea automáticamente
  al crear una fila en `auth.users`. `id` es exactamente `auth.uid()`. Incluye
  `role` como pista de compatibilidad/display; para autorización se debe usar
  el rol vigente de `clinic_memberships`, porque el usuario puede tener roles
  distintos en diferentes clínicas.
- `clinic_memberships`: rol por clínica (`admin`, `auxiliary`,
  `physiotherapist`, `patient`) y estado activo. No admite escrituras directas
  del cliente.
- `patients`, `patient_therapists`: expediente demográfico mínimo con cédula
  única por consultorio, archivado lógico y asignación de fisioterapeutas. La
  cuenta paciente solo se vincula una vez tras verificar por SMS el celular
  registrado y validar la cédula; no se permite cambiar una vinculación ya
  establecida.
- `patient_consents`: evidencia append-only de aceptación autenticada, con
  usuario, paciente, clínica, versión configurada y hora de captura del
  servidor. No almacena ni inventa texto legal; el alta solo registra esta
  evidencia si el cliente envía `p_accept_current_policy = true`.
- `guest_booking_consents`: evidencia append-only de la versión y hora de
  aceptación asociada a una reserva sin cuenta. No es accesible directamente
  desde los roles `anon` ni `authenticated`.
- `therapist_availability`: reglas semanales por fisioterapeuta, con fechas de
  vigencia y hora local de la clínica.
- `appointments`: reserva con intervalo `timestamptz`, fisioterapeuta, paciente
  y estado (`pending`, `confirmed`, `in_progress`, `completed`, `cancelled`,
  `no_show`). El cliente no inserta ni cambia filas directamente.
- `treatment_plans`, `treatment_sessions`: planes y sesiones numeradas. El RPC
  del plan crea sus filas de sesiones planeadas en la misma transacción; no se
  insertan datos iniciales.
- `clinical_notes`: notas clínicas inmutables una vez creadas. Fisioterapeuta
  asignado puede crear/verlas; auxiliar puede crearlas dentro de su clínica,
  pero no leerlas por defecto; paciente vinculado puede leer las propias.
  Admin puede leerlas para supervisión.
- `reviews`: calificación única por cita completada; paciente autor y personal
  de su clínica pueden leerla.
- `finance_entries`: movimientos COP de ingreso/costo, visibles y escribibles
  únicamente por admin; auxiliar no accede a finanzas. No se permite
  editar/borrar movimientos desde cliente.
- `audit_events`: eventos de creación/estado de citas, notas clínicas y
  movimientos financieros; solo lectura admin. No registra lecturas SELECT.

Todas las tablas habilitan RLS. Las políticas se complementan con privilegios
SQL explícitos: citas/sesiones, consentimientos y registro de auditoría no son
escribibles directamente por `authenticated`; no se concede acceso anónimo a
tablas. Las tres RPC de reserva pública son la única excepción y permiten
consultar disponibilidad y crear una reserva, sin exponer expedientes.

## RPC expuestas

Las RPC de personal requieren sesión autenticada. Las tres últimas de reserva
pública se llaman con el cliente anónimo y solo tienen `EXECUTE` para `anon`.

- `register_patient(p_clinic_id, p_accept_current_policy) -> uuid` (compatibilidad heredada; no se usa en la app actual): requiere
  `p_accept_current_policy = true`, deriva `auth.uid()`, `full_name` y `phone`
  de `profiles`, crea el paciente y su membresía `patient`, y registra la
  aceptación usando versión configurada y timestamp del servidor, todo en una
  transacción. No acepta paciente/rol/versión/fecha del cliente; no convierte
  una membresía staff existente en paciente. Falla si no hay versión
  configurada o perfil con nombre.
- `get_available_slots(p_clinic_id, p_date, p_duration_minutes default 60) ->
  table(therapist_id uuid, therapist_name text, starts_at timestamptz,
  ends_at timestamptz)`: requiere membresía activa; devuelve únicamente slots
  de fisioterapeutas activos, nunca filas de citas ni datos de pacientes.
  Genera franjas en la zona horaria clínica, filtra vigencia, horarios,
  reservas existentes y, si quien consulta es paciente, sus propios choques.
  Solo devuelve inicios posteriores a ahora. `p_duration_minutes` admite
  15–240 y es también el paso entre slots.
- `get_clinic_therapists(p_clinic_id) -> table(therapist_id uuid, full_name
  text)`: requiere membresía activa y devuelve todos los fisioterapeutas activos
  de esa clínica, incluso si no tienen cupos para una fecha. No expone teléfonos
  ni otros campos de `profiles`.
- `set_clinic_member_role(p_clinic_id, p_user_id, p_role)`: admin asigna roles
  no-admin; no puede cambiar su propio rol ni crear/elevar a otro admin.
- `book_appointment(p_clinic_id, p_therapist_id, p_starts_at, p_ends_at,
  p_reason, p_treatment_session_id) -> uuid`: reserva propia del paciente;
  deriva `patient_id` desde `auth.uid()` y exige la cuenta paciente vinculada.
  Valida disponibilidad local y conflictos de paciente/fisioterapeuta.
  Serializa las reservas con un advisory transaction lock por clínica y asocia
  una sesión opcional en la misma transacción.
- `book_appointment_for_patient(p_clinic_id, p_patient_id, p_therapist_id,
  p_starts_at, p_ends_at, p_reason, p_treatment_session_id) -> uuid`: reserva
  con paciente explícito, solo admin/auxiliar o fisioterapeuta asignado; si se
  invoca por un paciente, RLS/función comprueba que sea su propio paciente.
- `create_treatment_plan(p_clinic_id, p_patient_id, p_therapist_id, p_title,
  p_prescribed_sessions, p_starts_on, p_ends_on) -> uuid`: crea el plan y sus
  filas de sesiones planeadas en la misma transacción.
- `set_appointment_status(p_appointment_id, p_new_status)`: transiciones
  controladas; paciente solo puede cancelar una cita pendiente/confirmada que
  le pertenece. Sincroniza el estado de la sesión asociada.
- `record_clinical_note(p_clinic_id, p_patient_id, p_appointment_id, p_reason,
  p_observations, p_recommendations) -> uuid`: permite fisioterapeuta asignado
  y auxiliar de la misma clínica. Cita opcional debe pertenecer a la misma
  clínica/paciente; el fisioterapeuta solo puede referir una cita propia.
  Auxiliar puede insertar, pero no leer notas por defecto. Admin puede leerlas
  para supervisión.
- `create_review(p_clinic_id, p_patient_id, p_appointment_id, p_rating,
  p_comment) -> uuid`: permite reseña del paciente para una cita completada.
- `record_patient_consent(p_clinic_id) -> uuid`: registra/recupera la aceptación
  autenticada del paciente usando la versión de política configurada en la
  clínica. No recibe el usuario, hora ni versión desde el cliente.
- `get_public_booking_info(p_clinic_id) -> table(clinic_name, timezone,
  privacy_policy_url, booking_ready)`: información mínima que necesita la
  página pública.
- `claim_patient_account(p_clinic_id, p_document_number,
  p_accept_current_policy) -> uuid`: tras verificar un teléfono con Supabase
  Auth SMS, busca el expediente activo cuyo celular verificado y cédula
  coincidan; lo vincula una sola vez a la cuenta y registra el consentimiento
  con la versión vigente. La cédula por sí sola no autentica.
- `get_public_available_slots(p_clinic_id, p_date, p_duration_minutes default
  60) -> table(therapist_id, therapist_name, starts_at, ends_at)`: franjas
  futuras sin exponer citas existentes ni datos de pacientes.
- `book_guest_appointment(p_clinic_id, p_full_name, p_document_number,
  p_phone, p_therapist_id,
  p_starts_at, p_ends_at, p_accept_privacy, p_reason default null)`: crea un
  paciente o reutiliza el expediente coincidente, crea una cita `pending` y la
  evidencia del consentimiento en una transacción. Asigna el paciente al
  fisioterapeuta y ocupa la siguiente sesión pendiente de un plan vigente
  compatible, si existe. Exige aceptación, nombre, cédula y teléfono válidos,
  disponibilidad activa y horario libre. Limita a tres reservas invitadas
  activas en 24 horas por teléfono.
- Las funciones `is_clinic_member`, `has_clinic_role`, `is_patient_owner` y
  `is_assigned_therapist` son predicados booleanos de apoyo a RLS.

Para disponibilidad se permiten escrituras restringidas por RLS; las sesiones
de plan solo se crean por el RPC autorizado. Alta inicial de clínica/admin y
operaciones de mantenimiento excepcional requieren un proceso de backend
confiable o administración segura; no se debe exponer una clave secreta al
navegador. La vinculación opcional de paciente se limita al RPC
`claim_patient_account` tras OTP del celular y coincidencia de cédula.
Un operador confiable debe establecer `clinics.consent_policy_version` al
publicar una versión real de la política y configurar `privacy_policy_url` HTTPS
con `public_booking_enabled = true`; queda fuera del permiso de escritura del
cliente. El antiguo RPC `register_patient` solo debería llamarse después de una
aceptación explícita y no se usa en la app actual. El RPC separado `record_patient_consent(p_clinic_id)` sirve para
registrar una aceptación posterior/nueva versión con el paciente ya vinculado.
Su invocación también debe ocurrir únicamente después de la acción afirmativa
del usuario en la interfaz; no llamarlo automáticamente durante login.
La aplicación ofrece acceso opcional de paciente en `/paciente/acceso`; requiere
habilitar un proveedor SMS en Supabase Auth y verificar el celular registrado.
El registro de consentimiento demuestra qué versión
registró el usuario autenticado y cuándo; por sí sola no demuestra el texto
mostrado, la identidad civil, ni constituye una conclusión sobre validez legal.
`auth.users.raw_user_meta_data` no se utiliza como evidencia de consentimiento.

## Límites / revisión antes de producción

- La migración no configura autenticación, correo, almacenamiento de archivos,
  backups, retención, consentimiento, residencia ni controles operativos.
- La Edge Function de gestión del equipo debe desplegarse por separado; las
  migraciones SQL no la publican.
- RLS y auditoría necesitan revisión de seguridad y privacidad clínica para el
  uso previsto en Colombia. Los registros de auditoría cubren escrituras
  seleccionadas, no lecturas ni todos los cambios administrativos.
- La disponibilidad se comprueba al reservar; los cambios posteriores en
  disponibilidad no cancelan reservas existentes.
- `get_available_slots` calcula intervalos locales con la zona horaria IANA de
  la clínica; revisar y probar transiciones DST y duración/paso de slots en la
  zona real antes de producción.
- La reserva pública no requiere cuenta. El acceso opcional de paciente requiere
  un proveedor SMS de Supabase Auth. Las cuentas del equipo usan correo y
  contraseña.
- `p_accept_current_policy = true` registra una declaración explícita del
  cliente autenticado, no prueba que una casilla o texto legal específicos se
  hayan presentado; conservar el control UI y la revisión legal por separado.
- Las reservas se serializan a nivel de clínica por seguridad y simplicidad,
  lo que puede limitar rendimiento cuando crezca el volumen.
- Las migraciones no protegen contra bots de forma suficiente y no configuran
  correo, backups, monitoreo ni despliegue. Añade controles anti-spam y valida
  todas las políticas antes de usar datos reales.

## Mapeo exacto para el cliente TypeScript

Tablas y columnas publicadas por esta migración:

| Tabla | Columnas |
|---|---|
| `profiles` | `id` (UUID = `auth.uid()`), `full_name`, `role`, `phone`, `created_at`, `updated_at` |
| `clinics` | `id`, `name`, `timezone`, `consent_policy_version`, `public_booking_enabled`, `privacy_policy_url`, `created_at` |
| `clinic_memberships` | `clinic_id`, `user_id`, `role`, `active`, `created_at` |
| `patients` | `id`, `clinic_id`, `user_id`, `full_name`, `document_number`, `birth_date`, `phone`, `archived_at`, `created_by`, `created_at`, `updated_at` |
| `patient_consents` | `id`, `clinic_id`, `patient_id`, `subject_user_id`, `policy_version`, `accepted_at`, `captured_by` |
| `guest_booking_consents` | `id`, `clinic_id`, `patient_id`, `appointment_id`, `policy_version`, `accepted_at` |
| `patient_therapists` | `clinic_id`, `patient_id`, `therapist_id`, `assigned_by`, `assigned_at` |
| `therapist_availability` | `id`, `clinic_id`, `therapist_id`, `weekday` (ISO 1=lunes…7=domingo), `starts_at`, `ends_at`, `effective_from`, `effective_to`, `created_at` |
| `appointments` | `id`, `clinic_id`, `patient_id`, `therapist_id`, `starts_at`, `ends_at`, `reason`, `status`, `created_by`, `created_at`, `updated_at` |
| `treatment_plans` | `id`, `clinic_id`, `patient_id`, `therapist_id`, `title`, `prescribed_sessions`, `starts_on`, `ends_on`, `created_by`, `created_at` |
| `treatment_sessions` | `id`, `clinic_id`, `plan_id`, `session_number`, `status`, `appointment_id`, `completed_at`, `created_at` |
| `clinical_notes` | `id`, `clinic_id`, `patient_id`, `appointment_id`, `author_id`, `reason`, `observations`, `recommendations`, `created_at` |
| `reviews` | `id`, `clinic_id`, `patient_id`, `appointment_id`, `author_id`, `rating`, `comment`, `created_at` |
| `finance_entries` | `id`, `clinic_id`, `entry_type`, `amount_cop`, `category`, `description`, `occurred_on`, `created_by`, `created_at` |
| `audit_events` | `id`, `clinic_id`, `actor_id`, `action`, `entity`, `entity_id`, `details`, `created_at` |

Valores exactos de enums PostgreSQL:

- `app_role`: `admin`, `auxiliary`, `physiotherapist`, `patient`.
- `appointment_status`: `pending`, `confirmed`, `in_progress`, `completed`,
  `cancelled`, `no_show`.
- `finance_entry_type`: `income`, `cost`.
- `profiles.role` y `clinic_memberships.role` usan `app_role`. En UI, mostrar
  respectivamente “Administrador”, “Auxiliar”, “Fisioterapeuta” y “Paciente”.
- `treatment_sessions.status` es `text` con CHECK: `planned`, `booked`,
  `completed`, `missed`, `cancelled`.

RPCs disponibles (firma exacta, parámetros con prefijo `p_`):

- `register_patient(uuid, boolean)` — `(p_clinic_id, p_accept_current_policy)`;
  el booleano debe ser `true`.
- `get_available_slots(uuid, date, integer)` — `(p_clinic_id, p_date,
  p_duration_minutes)`; retorna `(therapist_id uuid, therapist_name text,
  starts_at timestamptz, ends_at timestamptz)`.
- `get_clinic_therapists(uuid)` — `(p_clinic_id)`; retorna exactamente
  `(therapist_id uuid, full_name text)`.
- `set_clinic_member_role(uuid, uuid, app_role)` — `(p_clinic_id, p_user_id, p_role)`.
- `book_appointment(uuid, uuid, timestamptz, timestamptz, text, uuid)` —
  `(p_clinic_id, p_therapist_id, p_starts_at, p_ends_at, p_reason,
  p_treatment_session_id)`; el paciente se resuelve desde `auth.uid()`.
- `book_appointment_for_patient(uuid, uuid, uuid, timestamptz, timestamptz,
  text, uuid)` — `(p_clinic_id, p_patient_id, p_therapist_id, p_starts_at,
  p_ends_at, p_reason, p_treatment_session_id)`.
- `create_treatment_plan(uuid, uuid, uuid, text, integer, date, date)` —
  `(p_clinic_id, p_patient_id, p_therapist_id, p_title,
  p_prescribed_sessions, p_starts_on, p_ends_on)`.
- `set_appointment_status(uuid, appointment_status)` —
  `(p_appointment_id, p_new_status)`.
- `record_clinical_note(uuid, uuid, uuid, text, text, text)` —
  `(p_clinic_id, p_patient_id, p_appointment_id, p_reason, p_observations,
  p_recommendations)`.
- `create_review(uuid, uuid, uuid, smallint, text)` —
  `(p_clinic_id, p_patient_id, p_appointment_id, p_rating, p_comment)`.
- `record_patient_consent(uuid)` — `(p_clinic_id)`; paciente, versión y hora
  se resuelven/configuran en la base.
- `get_public_booking_info(uuid)` — `(p_clinic_id)`; devuelve los datos mínimos
  públicos de la agenda y la política.
- `claim_patient_account(uuid, text, boolean)` — `(p_clinic_id,
  p_document_number, p_accept_current_policy)`; requiere celular verificado
  por OTP y coincide con cédula y teléfono del expediente.
- `get_public_available_slots(uuid, date, integer)` —
  `(p_clinic_id, p_date, p_duration_minutes)`; expone solo franjas libres.
- `book_guest_appointment(uuid, text, text, text, uuid, timestamptz,
  timestamptz, boolean, text)` — `(p_clinic_id, p_full_name,
  p_document_number, p_phone, p_therapist_id, p_starts_at, p_ends_at,
  p_accept_privacy, p_reason)`; solo rol SQL `anon`, crea o reutiliza el
  expediente, asigna el fisioterapeuta y cita pendiente con aceptación
  registrada.

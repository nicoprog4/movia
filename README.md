# Movia · Gestión de fisioterapia

Aplicación web adaptable para consultorios de fisioterapia en Colombia. El
paciente reserva desde `/reservar` con nombre, cédula y celular, sin crear una
cuenta. Si ya tiene expediente, puede vincularlo opcionalmente desde
`/paciente/acceso` con un código SMS. El equipo ingresa con usuario y contraseña
para gestionar agenda, pacientes, historias clínicas, planes, reseñas y
finanzas/exportaciones.

## Tecnología y estructura

- React, TypeScript y Vite para la aplicación web.
- Supabase Auth y PostgreSQL para cuentas del equipo, datos relacionales, RPC y
  políticas RLS.
- `src/features/` organiza la aplicación por funcionalidad. La API es la capa
  tipada de servicios que llama a PostgreSQL/Supabase; no se necesita un
  servidor Express separado para este MVP.
- La seguridad real reside en RLS y funciones SQL. Las rutas React solo
  controlan navegación y experiencia de usuario.
- Las funciones públicas de reserva usan un cliente Supabase anónimo separado
  de la sesión del personal. No leen tablas clínicas directamente; llaman
  únicamente RPC específicas de agenda.

Los cambios de identidad de paciente y seguimiento todavía requieren aplicar la
migración `20261203164500_patient_identity_and_control.sql` al proyecto remoto.
No uses datos reales hasta revisar esquema, privacidad, permisos y operación de
producción.

### Seguridad de las claves

Las claves `sb_secret_...` son credenciales administrativas, no contraseñas de
usuario. La clave secreta que se compartió en esta conversación debe rotarse en
Supabase Dashboard → **Settings → API Keys**: crea una clave secreta nueva,
actualiza cualquier uso local y elimina la clave expuesta. No la vuelvas a
pegar en chats ni la guardes en `.env.local`. La guía oficial es
[Rotar una clave filtrada](https://supabase.com/docs/guides/security/rotate-leaked-api-keys).

La clave `sb_publishable_...` sí puede estar en el frontend. Para Vite, el
nombre debe llevar prefijo `VITE_`; `SUPABASE_JWKS_URL` no lo usa esta
aplicación.

## Ejecutar y validar localmente

Requiere Node.js 20 o posterior:

```powershell
npm install
npm run dev
npm test
npm run build
npm audit
```

En local, el enlace público es `/reservar` y el acceso del equipo es `/login`.
Después de ingresar, el panel está en `/equipo`.

## Configuración de Supabase paso a paso

### 1. Crear la base y aplicar las migraciones

1. Crea un proyecto en Supabase. Usa la clave publicable en el frontend y la
   clave secreta solo en comandos locales administrativos. Si se compartió una
   clave secreta por chat, rótala en **Settings → API Keys** antes de usarla.
2. En **SQL Editor**, ejecuta una sola vez y en este orden:
   - [`supabase/migrations/20261203143000_initial_schema.sql`](./supabase/migrations/20261203143000_initial_schema.sql)
   - [`supabase/migrations/20261203152300_guest_booking.sql`](./supabase/migrations/20261203152300_guest_booking.sql)
   - [`supabase/migrations/20261203164500_patient_identity_and_control.sql`](./supabase/migrations/20261203164500_patient_identity_and_control.sql)
3. Si la migración inicial ya fue ejecutada, **no la vuelvas a ejecutar**:
   aplica solo las migraciones que falten, en orden. Si ya aplicaste las dos
   primeras, aplica únicamente la tercera. Comprueba el historial de
   migraciones antes de continuar.

Puedes comprobar el estado desde **SQL Editor**:

```sql
select to_regclass('public.clinics') as clinics_table,
       to_regprocedure('public.get_available_slots(uuid,date,integer)') as staff_slots_rpc,
       to_regprocedure('public.get_public_booking_info(uuid)') as public_booking_rpc,
       to_regprocedure('public.claim_patient_account(uuid,text,boolean)') as patient_access_rpc,
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'patients'
           and column_name = 'document_number'
       ) as patient_identity_column;
```

Si `clinics_table` es `NULL`, aplica las tres migraciones en orden. Si las dos
primeras están aplicadas y `patient_access_rpc` o `patient_identity_column` es
`NULL`/`false`, aplica únicamente la migración
`20261203164500_patient_identity_and_control.sql`. Si también falta
`public_booking_rpc`, aplica antes la migración `guest_booking`.

La migración de reserva pública habilita llamadas anónimas solo a tres
funciones concretas. No otorga permisos anónimos de lectura de pacientes,
expedientes, citas o historias clínicas.

### 2. Aprovisionar o recuperar el administrador

Antes de crear usuarios, configura `.env.local` con la URL del proyecto y
ejecuta los comandos siguientes desde PowerShell, en la carpeta del proyecto.
El script te pedirá la clave secreta recién rotada y una contraseña temporal;
ambas se escriben ocultas y no se guardan en archivos:

```powershell
.\scripts\provision-user.ps1 bootstrap admin@admin.com 'Administrador Movia' 'Mi consultorio'
```

Este comando crea la clínica, el usuario Auth y la membresía de administrador.
Guarda el UUID de clínica que aparece en la salida. Ejecuta el aprovisionamiento
inicial una sola vez. El usuario será `admin@admin.com` porque así se pasa en
el comando; la contraseña es exactamente la que escribiste en la solicitud
oculta. No hay un usuario `soyadmin` precreado: `soyadmin` solo funcionaría si
se escribió como esa contraseña al ejecutar el script, y es demasiado débil
para información real.

Si ya existe la clínica y `VITE_CLINIC_ID` apunta a ella, **no ejecutes
`provision:admin`**, porque crea una clínica adicional. Primero revisa
**Supabase Dashboard → Authentication → Users**:

- Si `admin@admin.com` ya existe, restablece su contraseña con el paso 5.
- Si no hay un administrador activo, puedes crear el primero para esa clínica
  con el comando siguiente. El comando se niega a crear otro admin si ya hay
  uno activo:

  ```powershell
  .\scripts\provision-user.ps1 admin-existing admin@admin.com 'Administrador Movia'
  ```

El proyecto no trae una cuenta auxiliar ni una cuenta de paciente de prueba.
El paciente no tiene usuario/contraseña: entra por `/reservar` y deja su nombre
y celular. El auxiliar se crea en el paso 6.

### 3. Crear `.env.local` y conectar el frontend

Crea o ajusta `.env.local` en la raíz del proyecto. El frontend reconoce la
clave publicable actual y mantiene compatibilidad con el nombre antiguo
`VITE_SUPABASE_ANON_KEY`:

```dotenv
VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=TU_CLAVE_PUBLICABLE
VITE_CLINIC_ID=UUID_DE_LA_CLINICA
```

Solo `VITE_SUPABASE_PUBLISHABLE_KEY` o el `anon` antiguo pueden ir en el
frontend. **Nunca** pongas `SUPABASE_SECRET_KEY` en una variable `VITE_*`, un
archivo versionado, el navegador o el sitio publicado. Reinicia `npm run dev`
después de modificar el entorno.

### 4. Habilitar la administración de auxiliares y fisioterapeutas

La pantalla de administración está en `/equipo/personal`. Para que pueda crear
cuentas de Supabase Auth de forma segura, despliega una sola vez la función
`supabase/functions/manage-staff/index.ts` desde la carpeta del proyecto:

```powershell
supabase login
supabase functions deploy manage-staff --project-ref TU_PROJECT_REF
```

El `TU_PROJECT_REF` es la parte anterior a `.supabase.co` en la URL del proyecto.
Supabase entrega la clave de servidor a la función en su entorno seguro; no la
copies al frontend. Después, entra como admin y agrega al equipo desde
`/equipo/personal`. Usa una contraseña temporal de al menos 12 caracteres y
compártela por un canal privado. El miembro puede restablecerla desde
“¿Olvidaste tu contraseña?” en `/login`.

### 5. Publicar la política de privacidad y habilitar reservas

Publica primero la política oficial del consultorio en una dirección pública
HTTPS. No uses una URL o versión de ejemplo ni inventes el texto legal. En
**SQL Editor**, configura URL, versión y habilitación en la clínica:

```sql
update public.clinics
set privacy_policy_url = 'https://TU-DOMINIO/politica-de-tratamiento-de-datos',
    consent_policy_version = 'VERSION-REAL-PUBLICADA',
    public_booking_enabled = true
where id = 'UUID_DE_LA_CLINICA';
```

El enlace y la versión deben corresponder a la política efectivamente publicada.
La reserva pública permanece deshabilitada si falta la URL HTTPS o la versión.
Consulta con el responsable de privacidad sobre tratamiento de datos sensibles
de salud en Colombia antes de operar.

Para comprobar que Supabase ya reconoce la migración y el identificador de
clínica, ejecuta en SQL Editor:

```sql
select to_regprocedure('public.get_public_booking_info(uuid)') as booking_rpc,
       id, name, public_booking_enabled, consent_policy_version, privacy_policy_url
from public.clinics
where id = 'UUID_DE_LA_CLINICA';
```

`booking_rpc` debe mostrar `get_public_booking_info(uuid)` y la consulta debe
devolver la clínica. Si el RPC aparece como `NULL`, aplica la migración de
reserva pública. Si la clínica no aparece, corrige `VITE_CLINIC_ID` con el UUID
impreso al crear el admin. Después de aplicar el SQL, el esquema de API se
puede refrescar con `NOTIFY pgrst, 'reload schema';`.

### 6. Restablecer una contraseña del equipo

En **Supabase → Authentication → URL Configuration**, agrega
`http://localhost:5173/auth/establecer-contrasena` a **Redirect URLs** y agrega
el mismo path con el dominio HTTPS cuando publiques. Configura el proveedor de
correo/SMTP de Supabase para entregar los mensajes. En `/login`, escribe el
correo de la cuenta y selecciona **¿Olvidaste tu contraseña?**. El enlace abre
un formulario para establecer una contraseña nueva de al menos 12 caracteres.
Esto funciona también para el admin.

### 7. Crear o desactivar auxiliares y fisioterapeutas

Después de desplegar `manage-staff`, entra como admin y abre
`/equipo/personal`. Allí crea cuentas `Auxiliar` o `Fisioterapeuta`, y activa o
desactiva su acceso. Desactivar conserva pacientes, citas e historial. Cuando
se agrega un fisioterapeuta, asígnale disponibilidad en `/equipo/agenda`; solo
entonces aparecerán horarios reservables.

## Comprobar el flujo de punta a punta

1. Ejecuta `npm run dev` y abre `/login`. Entra con la cuenta administrativa.
2. Desde `/equipo/personal`, crea un usuario `Fisioterapeuta` y otro `Auxiliar`.
3. En el panel `/equipo/agenda`, registra una disponibilidad futura para un
   fisioterapeuta. Verifica que sus franjas aparezcan en la agenda del equipo.
4. Comprueba en SQL Editor que la URL y versión de privacidad están configuradas
   y que `public_booking_enabled` está en `true`.
5. Abre `/reservar` en una ventana privada o en otro dispositivo. Selecciona
   fecha y horario, escribe nombre, cédula y celular, acepta la política y
   solicita la cita. El paciente no necesita correo ni contraseña. Los bloques
   se ofrecen según la duración configurada (actualmente 60 minutos).
6. La reserva crea un expediente básico y una cita `pending`. Desde
   `/equipo/agenda`, el equipo revisa y confirma la cita. Si ya existe un plan
   vigente compatible con el fisioterapeuta elegido, la cita ocupa su siguiente
   sesión pendiente automáticamente.
7. El equipo continúa la atención desde **Pacientes** e **Historias clínicas**.
   El administrador registra costos/ventas en **Finanzas** y puede exportar
   CSV compatible con Excel y Google Sheets.
8. Para crear una cuenta opcional de paciente, configura un proveedor SMS en
   **Supabase → Authentication → Providers → Phone**. Cuando el consultorio ya
   tenga un expediente activo, el paciente abre `/paciente/acceso`, escribe la
   misma cédula y celular registrados, acepta la política y verifica el código
   SMS. La cédula no es contraseña. El paciente puede seguir reservando sin
   iniciar sesión.
9. Prueba los roles por separado: admin (incluida lectura supervisora de notas
   clínicas), auxiliar (sin finanzas ni lectura de notas) y fisioterapeuta
   (pacientes asignados). El paciente autenticado solo ve su proceso, citas y
   reseñas.

La protección actual limita a tres reservas invitadas activas en 24 horas por
número telefónico, pero no sustituye CAPTCHA ni controles profesionales
anti-spam. Antes de publicar, añade protección contra bots, prueba las políticas
RLS/RPC con casos autorizados y no autorizados, configura HTTPS, correo,
backups y monitoreo.

## Roles

| Rol | Acceso |
|---|---|
| Administrador | Agenda, pacientes, asignaciones, disponibilidad, informes, finanzas y lectura supervisora de notas clínicas. |
| Auxiliar | Agenda, pacientes, planes y creación de notas; no tiene finanzas ni lectura de notas clínicas. |
| Fisioterapeuta | Agenda/disponibilidad propia, pacientes asignados, planes y notas de atención. |
| Paciente invitado | Reserva con nombre, cédula y celular; no necesita cuenta ni puede acceder al panel. |
| Paciente con cuenta opcional | Vincula su expediente mediante OTP SMS y consulta únicamente su proceso, citas y reseñas. |

El esquema es una base inicial y no equivale a aprobación legal, clínica ni de
seguridad para producción. No almacena archivos clínicos y no registra lecturas
SELECT en auditoría.

## Publicar la web

Es un sitio estático. Usa `npm run build` y publica `dist` en Vercel, Netlify u
otro hosting estático con fallback SPA para `/reservar`, `/login`,
`/paciente/acceso` y `/equipo/*`.
Configura las tres variables públicas de `.env.local` en el proveedor y registra
el dominio HTTPS en las URL permitidas de Supabase Auth. Esta versión no está
desplegada en hosting.

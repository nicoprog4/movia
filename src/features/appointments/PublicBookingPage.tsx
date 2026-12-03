import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { clinicId, isSupabaseConfigured } from '../../lib/supabase'
import { localDateInputValue } from '../../lib/format'
import {
  bookGuestAppointment,
  getPublicAvailableSlots,
  getPublicBookingInfo,
} from './publicBookingService'
import type { PublicBookingInfo, PublicSlot } from './publicBookingService'

function addDays(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + days))
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
}

function slotLabel(value: string, timezone: string) {
  return new Intl.DateTimeFormat('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(value))
}

function slotRangeLabel(slot: PublicSlot, timezone: string) {
  return `${slotLabel(slot.starts_at, timezone)}–${slotLabel(slot.ends_at, timezone)}`
}

function appointmentLabel(slot: PublicSlot, timezone: string) {
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'full',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(slot.starts_at))
}

export function PublicBookingPage() {
  const today = localDateInputValue()
  const [date, setDate] = useState(today)
  const [info, setInfo] = useState<PublicBookingInfo | null>(null)
  const [slots, setSlots] = useState<PublicSlot[]>([])
  const [selectedSlot, setSelectedSlot] = useState<PublicSlot | null>(null)
  const [fullName, setFullName] = useState('')
  const [documentNumber, setDocumentNumber] = useState('')
  const [phone, setPhone] = useState('')
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false)
  const [loadingInfo, setLoadingInfo] = useState(true)
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    if (!isSupabaseConfigured || !clinicId) {
      setLoadingInfo(false)
      return
    }

    void getPublicBookingInfo().then((result) => {
      if (active) setInfo(result)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el consultorio.')
    }).finally(() => {
      if (active) setLoadingInfo(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!info?.booking_ready || !date) {
      setSlots([])
      setSelectedSlot(null)
      return
    }
    let active = true
    setLoadingSlots(true)
    setError('')
    setSelectedSlot(null)
    void getPublicAvailableSlots(date).then((result) => {
      if (active) setSlots(result)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los horarios.')
    }).finally(() => {
      if (active) setLoadingSlots(false)
    })
    return () => { active = false }
  }, [date, info?.booking_ready])

  const maxDate = useMemo(() => addDays(today, 90), [today])
  const dateLabel = useMemo(() => new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'full',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00.000Z`)), [date])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedSlot || !acceptedPrivacy) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await bookGuestAppointment({
        fullName: fullName.trim(),
        documentNumber: documentNumber.replace(/\D/g, ''),
        phone: phone.trim(),
        slot: selectedSlot,
      })
      setSuccess(`Solicitud recibida para ${appointmentLabel(selectedSlot, info?.timezone ?? 'America/Bogota')}. El consultorio confirmará la cita.`)
      setSelectedSlot(null)
      setFullName('')
      setDocumentNumber('')
      setPhone('')
      setAcceptedPrivacy(false)
      try {
        setSlots(await getPublicAvailableSlots(date))
      } catch (refreshError) {
        const detail = refreshError instanceof Error ? refreshError.message : 'Error desconocido.'
        setError(`La solicitud quedó registrada, pero no se pudo actualizar la disponibilidad: ${detail}`)
      }
    } catch (bookingError) {
      setError(bookingError instanceof Error ? bookingError.message : 'No se pudo solicitar la cita.')
      try {
        setSlots(await getPublicAvailableSlots(date))
      } catch (refreshError) {
        const detail = refreshError instanceof Error ? refreshError.message : 'Error desconocido.'
        setError((current) => `${current} No se pudo actualizar la disponibilidad: ${detail}`)
      }
    } finally {
      setBusy(false)
    }
  }

  const clinicName = info?.clinic_name ?? 'Movia'

  return <main className="public-booking">
    <header className="booking-header">
      <Link className="booking-brand" to="/reservar" aria-label="Movia, reservar cita"><span className="brand-mark"><span /><span /><span /><span /></span><span><b>movia</b><small>FISIOTERAPIA</small></span></Link>
      <div className="booking-header-right"><span className="booking-secure"><i /> Reserva en línea</span><Link className="booking-staff-link" to="/login">Acceso del equipo <span>↗</span></Link></div>
    </header>

    <section className="booking-hero">
      <div className="booking-intro">
        <p className="booking-eyebrow"><span>✳</span> CUIDAMOS TU MOVIMIENTO</p>
        <h1>Tu próxima sesión,<br /><em>más cerca.</em></h1>
        <p className="booking-lead">Elige el horario que mejor te funciona y déjanos tus datos. Sin crear una cuenta y en solo unos pasos.</p>
        <div className="booking-promise"><span className="promise-icon">✓</span><span><b>Atención personalizada</b><small>El equipo revisará y confirmará tu solicitud.</small></span></div>
        <div className="booking-promise"><span className="promise-icon">◷</span><span><b>Reserva sencilla</b><small>Te pediremos nombre, cédula y celular para identificar tu expediente.</small></span></div>
        <div className="booking-intro-foot"><span>Un consultorio en movimiento</span><span>© {new Date().getFullYear()} Movia</span></div>
      </div>

      <section className="booking-card" aria-labelledby="booking-title">
        <div className="booking-card-heading"><div><p className="booking-card-kicker">AGENDA EN LÍNEA</p><h2 id="booking-title">{clinicName}</h2><p>Selecciona una fecha y un horario disponible.</p></div><span className="booking-card-mark">✳</span></div>

        {!isSupabaseConfigured || !clinicId
          ? <div className="booking-notice" role="status"><b>Reservas en configuración</b><span>El consultorio debe configurar su conexión a Supabase para habilitar la agenda.</span></div>
          : loadingInfo
            ? <div className="booking-loading" role="status"><span className="loading-mark">✳</span><p>Cargando disponibilidad…</p></div>
            : !info
              ? <div className="booking-notice booking-error" role="alert"><b>No encontramos el consultorio</b><span>{error || 'El VITE_CLINIC_ID no coincide con una clínica. Usa el UUID que devolvió el aprovisionamiento del administrador.'}</span></div>
              : !info.booking_ready
                ? <div className="booking-notice" role="status"><b>Agenda temporalmente no disponible</b><span>El consultorio debe completar la configuración de su política de privacidad antes de recibir reservas en línea.</span></div>
                : <>
                  {error && <div className="booking-alert" role="alert">{error}</div>}
                  {success && <div className="booking-success" role="status"><b>¡Listo! Recibimos tu solicitud.</b><span>{success}</span><small>Tu cita queda pendiente hasta que el consultorio la confirme.</small></div>}
                  <form className="booking-form" onSubmit={(event) => void submit(event)}>
                    <label className="booking-field">Fecha de tu cita<input type="date" value={date} min={today} max={maxDate} onChange={(event) => { setDate(event.target.value); setSuccess('') }} required /></label>
                    <div className="booking-slots-section">
                      <div className="booking-slots-title"><b>Horarios disponibles</b><span>{loadingSlots ? 'Buscando…' : slots.length ? `${slots.length} opciones` : 'Sin horarios para esta fecha'}</span></div>
                      <p className="booking-date-label">{dateLabel}</p>
                      {loadingSlots
                        ? <div className="booking-slots-empty">Consultando la agenda del equipo…</div>
                        : slots.length
                          ? <div className="booking-slots">{slots.map((slot) => <button key={`${slot.therapist_id}-${slot.starts_at}`} type="button" className={`booking-slot${selectedSlot?.therapist_id === slot.therapist_id && selectedSlot.starts_at === slot.starts_at ? ' selected' : ''}`} onClick={() => { setSelectedSlot(slot); setSuccess('') }} aria-pressed={selectedSlot?.therapist_id === slot.therapist_id && selectedSlot.starts_at === slot.starts_at}><b>{slotRangeLabel(slot, info.timezone)}</b><small>{slot.therapist_name}</small></button>)}</div>
                          : <div className="booking-slots-empty">Prueba con otra fecha para ver más opciones.</div>}
                    </div>
                    <div className="booking-fields-row">
                      <label className="booking-field">Nombre completo<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Como te llamas" minLength={2} maxLength={160} required /></label>
                      <label className="booking-field">Número de cédula<input autoComplete="off" inputMode="numeric" pattern="[0-9 .-]{5,20}" value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} placeholder="Tu número de identificación" minLength={5} maxLength={20} required /></label>
                      <label className="booking-field">Celular<input type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+57 300 000 0000" maxLength={40} required /></label>
                    </div>
                    {info.privacy_policy_url
                      ? <label className="booking-consent"><input type="checkbox" checked={acceptedPrivacy} onChange={(event) => setAcceptedPrivacy(event.target.checked)} required /><span>Confirmo que consulté y acepto la <a href={info.privacy_policy_url} target="_blank" rel="noreferrer">política de tratamiento de datos</a> del consultorio para gestionar mi cita.</span></label>
                      : <div className="booking-notice booking-error" role="alert">No se puede reservar hasta que el consultorio publique su política de privacidad.</div>}
                    <button className="booking-submit" type="submit" disabled={!selectedSlot || !acceptedPrivacy || busy || loadingSlots}>{busy ? 'Enviando solicitud…' : 'Solicitar cita'}<span aria-hidden="true">→</span></button>
                    <p className="booking-disclaimer">No compartas información clínica en este formulario. Usaremos tus datos para gestionar la cita y relacionarla con tu expediente; el equipo se comunicará contigo para confirmarla.</p>
                  </form>
                </>}
      </section>
    </section>

    <footer className="booking-footer"><span>Movia · Fisioterapia</span><span>Tu información se utiliza únicamente para gestionar la solicitud de cita.</span><Link to="/paciente/acceso">¿Ya tienes terapias? Consulta tu proceso</Link><Link to="/login">¿Trabajas en el consultorio? Inicia sesión</Link></footer>
  </main>
}

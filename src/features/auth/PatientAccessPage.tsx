import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { clinicId, isSupabaseConfigured, supabase } from '../../lib/supabase'
import { getPublicBookingInfo } from '../appointments/publicBookingService'

function colombianPhone(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.length === 10) return `+57${digits}`
  if (digits.length === 12 && digits.startsWith('57')) return `+${digits}`
  throw new Error('Escribe un celular colombiano de 10 dígitos, o con el indicativo +57.')
}

export function PatientAccessPage() {
  const [documentNumber, setDocumentNumber] = useState('')
  const [phone, setPhone] = useState('')
  const [verifiedPhone, setVerifiedPhone] = useState('')
  const [code, setCode] = useState('')
  const [privacyUrl, setPrivacyUrl] = useState<string | null>(null)
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false)
  const [step, setStep] = useState<'identity' | 'code'>('identity')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    if (!isSupabaseConfigured || !clinicId) return
    void getPublicBookingInfo().then((info) => {
      if (active) setPrivacyUrl(info?.privacy_policy_url ?? null)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar la política del consultorio.')
    })
    return () => { active = false }
  }, [])

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!supabase || !clinicId) {
      setError('El consultorio todavía no está conectado. Intenta más tarde o reserva sin cuenta.')
      return
    }
    const digits = documentNumber.replace(/\D/g, '')
    if (digits.length < 5 || digits.length > 15) {
      setError('Revisa el número de cédula.')
      return
    }
    if (!privacyUrl || !acceptedPrivacy) {
      setError('Consulta y acepta la política de privacidad vigente para continuar.')
      return
    }

    setBusy(true)
    try {
      const normalizedPhone = colombianPhone(phone)
      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: normalizedPhone,
        options: { shouldCreateUser: true },
      })
      if (otpError) throw otpError
      setVerifiedPhone(normalizedPhone)
      setStep('code')
      setMessage('Enviamos un código por SMS. Si no llega, revisa el número o solicita otro.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo enviar el código.')
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !clinicId) return
    setError('')
    setMessage('')
    setBusy(true)
    let verified = false
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        phone: verifiedPhone,
        token: code.trim(),
        type: 'sms',
      })
      if (verifyError) throw verifyError
      verified = true

      const { error: claimError } = await supabase.rpc('claim_patient_account', {
        p_clinic_id: clinicId,
        p_document_number: documentNumber.replace(/\D/g, ''),
        p_accept_current_policy: acceptedPrivacy,
      })
      if (claimError) throw claimError

      window.location.assign('/equipo/mi-proceso')
    } catch (verificationError) {
      const detail = verificationError instanceof Error
        ? verificationError.message
        : 'No se pudo verificar el código y relacionar tu expediente.'
      if (verified) {
        try {
          const { error: signOutError } = await supabase.auth.signOut()
          if (signOutError) throw signOutError
        } catch (signOutError) {
          setError(`${detail} Además, no se pudo cerrar la sesión: ${signOutError instanceof Error ? signOutError.message : 'error desconocido'}.`)
          return
        }
      }
      setError(detail)
    } finally {
      setBusy(false)
    }
  }

  return <main className="patient-access">
    <section className="patient-access-card card card-pad">
      <Link className="booking-brand patient-access-brand" to="/reservar"><span className="brand-mark"><span /><span /><span /><span /></span><span><b>movia</b><small>FISIOTERAPIA</small></span></Link>
      <p className="page-overline">ACCESO OPCIONAL DE PACIENTE</p>
      <h1>Consulta tu proceso</h1>
      <p className="auth-description">Verificamos tu celular antes de relacionar la cédula con tu expediente. La cédula sola no sirve como contraseña.</p>
      {error && <div className="page-alert" role="alert">{error}</div>}
      {message && <div className="page-success" role="status">{message}</div>}

      {step === 'identity'
        ? <form className="form-grid" onSubmit={(event) => void sendCode(event)}>
          <label className="field">Cédula<input inputMode="numeric" autoComplete="off" value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} minLength={5} maxLength={20} required /></label>
          <label className="field">Celular registrado<input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="300 000 0000" required /></label>
          {privacyUrl
            ? <label className="booking-consent"><input type="checkbox" checked={acceptedPrivacy} onChange={(event) => setAcceptedPrivacy(event.target.checked)} required /><span>Leí y acepto la <a href={privacyUrl} target="_blank" rel="noreferrer">política de tratamiento de datos</a>.</span></label>
            : <div className="booking-notice">El consultorio debe publicar su política antes de habilitar el acceso de pacientes.</div>}
          <button className="button button-primary" type="submit" disabled={busy || !privacyUrl}>{busy ? 'Enviando código…' : 'Enviar código al celular'}</button>
        </form>
        : <form className="form-grid" onSubmit={(event) => void verifyCode(event)}>
          <p className="field-hint">Código enviado a {verifiedPhone}.</p>
          <label className="field">Código SMS<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} required maxLength={10} /></label>
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Verificando…' : 'Verificar y abrir mi proceso'}</button>
          <button className="button button-secondary" type="button" onClick={() => { setStep('identity'); setCode(''); setMessage('') }}>Cambiar celular o cédula</button>
        </form>}

      <div className="patient-access-links"><Link to="/reservar">Reservar una cita sin cuenta</Link><Link to="/login">Acceso del equipo</Link></div>
      <p className="field-hint">Si es tu primera vez, agenda primero. Después de que el consultorio registre tu expediente, podrás vincularlo con estos datos.</p>
    </section>
  </main>
}

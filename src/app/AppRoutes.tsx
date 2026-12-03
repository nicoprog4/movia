import { lazy, Suspense } from 'react'
import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { LoginPage } from '../features/auth/AuthPages'
import { useAuth } from '../features/auth/AuthProvider'
import { ClinicLayout } from '../features/layout/ClinicLayout'
import type { AppRole } from '../features/auth/auth.types'

const AgendaPage = lazy(() => import('../features/appointments/AgendaPage').then((module) => ({ default: module.AgendaPage })))
const AuditPage = lazy(() => import('../features/audit/AuditPage').then((module) => ({ default: module.AuditPage })))
const PublicBookingPage = lazy(() => import('../features/appointments/PublicBookingPage').then((module) => ({ default: module.PublicBookingPage })))
const PatientAccessPage = lazy(() => import('../features/auth/PatientAccessPage').then((module) => ({ default: module.PatientAccessPage })))
const PasswordUpdatePage = lazy(() => import('../features/auth/PasswordUpdatePage').then((module) => ({ default: module.PasswordUpdatePage })))
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const FinancePage = lazy(() => import('../features/finance/FinancePage').then((module) => ({ default: module.FinancePage })))
const ClinicalPage = lazy(() => import('../features/clinical/ClinicalPage').then((module) => ({ default: module.ClinicalPage })))
const PatientDirectoryPage = lazy(() => import('../features/patients/PatientPages').then((module) => ({ default: module.PatientDirectoryPage })))
const PatientProcessPage = lazy(() => import('../features/patients/PatientPages').then((module) => ({ default: module.PatientProcessPage })))
const StaffManagementPage = lazy(() => import('../features/auth/StaffManagementPage').then((module) => ({ default: module.StaffManagementPage })))

function LoadingScreen({ message = 'Preparando tu espacio…' }: { message?: string }) {
  return <main className="loading-screen"><span className="loading-mark">✳</span><p>{message}</p></main>
}

function ProfileError({ error, onSignOut }: { error: string; onSignOut: () => void }) {
  return <main className="profile-error"><div className="profile-error-card"><span className="error-icon">!</span><p className="auth-eyebrow">ACCESO A TU ESPACIO</p><h1>No pudimos validar tu perfil</h1><p>{error}</p><button className="auth-submit" onClick={onSignOut}>Cerrar sesión</button></div></main>
}

function GuardedRoute() {
  const { user, profile, loading, error, configured, signOut } = useAuth()

  if (!configured) return <Navigate to="/login" replace />
  if (loading) return <LoadingScreen />
  if (!user) return <Navigate to="/login" replace />
  if (error || !profile) return <ProfileError error={error ?? 'No encontramos el perfil asociado a esta cuenta.'} onSignOut={() => { void signOut() }} />
  return <Outlet />
}

function RoleGuard({ roles }: { roles: AppRole[] }) {
  const { profile } = useAuth()
  return profile && roles.includes(profile.role) ? <Outlet /> : <Navigate to="/equipo" replace />
}

function ClinicHome() {
  const { profile } = useAuth()
  return profile?.role === 'patient'
    ? <Navigate to="/equipo/mi-proceso" replace />
    : <DashboardPage />
}

export function AppRoutes() {
  const { user, profile } = useAuth()

  return <Suspense fallback={<LoadingScreen />}><Routes>
    <Route path="/" element={<Navigate to="/reservar" replace />} />
    <Route path="/reservar" element={<PublicBookingPage />} />
    <Route path="/paciente/acceso" element={<PatientAccessPage />} />
    <Route path="/auth/establecer-contrasena" element={<PasswordUpdatePage />} />
    <Route path="/login" element={user && profile ? <Navigate to="/equipo" replace /> : <LoginPage />} />
    <Route element={<GuardedRoute />}>
      <Route path="/equipo" element={<ClinicLayout />}>
        <Route index element={<ClinicHome />} />
        <Route element={<RoleGuard roles={['admin', 'auxiliary', 'physiotherapist']} />}>
          <Route path="agenda" element={<AgendaPage />} />
        </Route>
        <Route element={<RoleGuard roles={['patient']} />}>
          <Route path="mi-proceso" element={<PatientProcessPage />} />
        </Route>
        <Route element={<RoleGuard roles={['admin', 'auxiliary', 'physiotherapist']} />}>
          <Route path="pacientes" element={<PatientDirectoryPage />} />
          <Route path="pacientes/:id" element={<PatientProcessPage />} />
        </Route>
        <Route element={<RoleGuard roles={['admin', 'auxiliary', 'physiotherapist']} />}>
          <Route path="historias" element={<ClinicalPage />} />
        </Route>
        <Route element={<RoleGuard roles={['admin']} />}>
          <Route path="personal" element={<StaffManagementPage />} />
          <Route path="finanzas" element={<FinancePage />} />
          <Route path="actividad" element={<AuditPage />} />
        </Route>
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/reservar" replace />} />
  </Routes></Suspense>
}

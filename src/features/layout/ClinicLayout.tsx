import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { roleLabels } from '../auth/auth.types'
import type { AppRole } from '../auth/auth.types'

type NavItem = { label: string; path: string; icon: string; roles: AppRole[] }

const navigation: NavItem[] = [
  { label: 'Resumen', path: '/equipo', icon: '⌂', roles: ['admin', 'auxiliary', 'physiotherapist'] },
  { label: 'Agenda', path: '/equipo/agenda', icon: '▦', roles: ['admin', 'auxiliary', 'physiotherapist'] },
  { label: 'Mi proceso', path: '/equipo/mi-proceso', icon: '✳', roles: ['patient'] },
  { label: 'Agendar cita', path: '/reservar', icon: '◷', roles: ['patient'] },
  { label: 'Pacientes', path: '/equipo/pacientes', icon: '♧', roles: ['admin', 'auxiliary', 'physiotherapist'] },
  { label: 'Historias clínicas', path: '/equipo/historias', icon: '▤', roles: ['admin', 'auxiliary', 'physiotherapist'] },
  { label: 'Equipo', path: '/equipo/personal', icon: '♙', roles: ['admin'] },
  { label: 'Finanzas', path: '/equipo/finanzas', icon: '↗', roles: ['admin'] },
  { label: 'Actividad', path: '/equipo/actividad', icon: '◷', roles: ['admin'] },
]

export function ClinicLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutMessage, setLogoutMessage] = useState('')

  if (!profile) return null

  async function logout() {
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      setLogoutMessage(error instanceof Error ? error.message : 'No se pudo cerrar la sesión.')
    }
  }

  return <div className="clinic-shell">
    <aside className={`clinic-sidebar ${menuOpen ? 'is-open' : ''}`}>
      <NavLink className="clinic-brand" to="/equipo" aria-label="Movia, inicio" onClick={() => setMenuOpen(false)}>
        <span className="brand-mark"><span /><span /><span /><span /></span><span><b>movia</b><small>FISIOTERAPIA</small></span>
      </NavLink>
      <div className="clinic-identity"><span className="clinic-monogram">{profile.clinic_name.trim().charAt(0).toUpperCase()}</span><span><b>{profile.clinic_name}</b><small>Consultorio de fisioterapia</small></span><i>⌄</i></div>
      <p className="sidebar-caption">ESPACIO DE TRABAJO</p>
      <nav className="clinic-nav" aria-label="Navegación principal">{navigation.filter((item) => item.roles.includes(profile.role)).map((item) => <NavLink key={item.path} to={item.path} end={item.path === '/equipo'} className={({ isActive }) => `clinic-nav-link${isActive ? ' active' : ''}`} onClick={() => setMenuOpen(false)}><span className="nav-glyph" aria-hidden="true">{item.icon}</span><span>{item.label}</span><span className="nav-chevron">›</span></NavLink>)}</nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-support"><span className="support-spark">✳</span><b>¿Necesitas una mano?</b><p>Consulta con el administrador de tu consultorio si necesitas ayuda con tu cuenta.</p></div>
      <div className="signed-profile"><span className="signed-avatar">{profile.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><span className="signed-copy"><b>{profile.full_name}</b><small>{roleLabels[profile.role]}</small></span><button className="logout-button" onClick={() => void logout()} aria-label="Cerrar sesión" title="Cerrar sesión">↗</button></div>
    </aside>
    {menuOpen && <button className="mobile-backdrop" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)} />}
    <main className="clinic-main">
      <header className="clinic-topbar"><button className="mobile-menu-button" onClick={() => setMenuOpen((open) => !open)} aria-label="Abrir menú">☰</button><div className="topbar-crumb"><span>Consultorio</span><span>›</span><b>{profile.clinic_name}</b></div><div className="topbar-meta"><span className="secure-dot" /> Sesión segura <span className="topbar-divider" /><span>{new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: profile.timezone }).format(new Date())}</span></div></header>
      <div className="clinic-content"><Outlet /></div>
      {logoutMessage && <div className="toast" role="alert"><span className="toast-mark">!</span>{logoutMessage}</div>}
      <footer className="clinic-footer"><span className="footer-status-dot" /> Sesión iniciada con tu cuenta <span>•</span> © {new Date().getFullYear()} Movia</footer>
    </main>
  </div>
}

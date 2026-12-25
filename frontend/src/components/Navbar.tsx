import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { LogOut, LayoutDashboard, GraduationCap, Users, Menu, X, Compass, Upload } from 'lucide-react'
import { useState } from 'react'

export default function Navbar() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout, hasRole } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)

  const navLinks = [
    { href: '/app/catalog', label: 'Catalog', icon: Compass, roles: ['student', 'instructor', 'super_admin'] },
    { href: '/app/uploads', label: 'Uploads', icon: Upload, roles: ['student', 'instructor'] },
    { href: '/app/dashboard', label: 'My Courses', icon: LayoutDashboard, roles: ['student'] },
    { href: '/app/instructor', label: 'Courses', icon: GraduationCap, roles: ['instructor', 'super_admin'] },
    { href: '/app/admin', label: 'Dashboard', icon: Users, roles: ['super_admin'] },
  ]

  const visibleLinks = navLinks.filter((l) =>
    l.roles.some((r) => hasRole(r)) && (l.href !== '/app/uploads' || !hasRole('super_admin')),
  )

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-200">
      <nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Main navigation">
        <div className="flex h-16 items-center justify-between">
          <Link to="/" className="flex items-center space-x-2" aria-label="VertexLearn AI Home">
            <div className="h-8 w-8 rounded-lg bg-primary-600 flex items-center justify-center">
              <GraduationCap className="h-5 w-5 text-white" />
            </div>
            <span className="font-display text-xl font-bold text-slate-900 hidden sm:block">VertexLearn AI</span>
          </Link>

          <div className="hidden md:flex md:items-center md:space-x-6">
            {visibleLinks.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                className={`flex items-center space-x-1.5 text-sm font-medium transition-colors ${
                  location.pathname.startsWith(link.href) ? 'text-primary-600' : 'text-slate-600 hover:text-primary-600'
                }`}
              >
                <link.icon className="h-4 w-4" />
                <span>{link.label}</span>
              </Link>
            ))}

            <div className="flex items-center space-x-4 pl-4 border-l border-slate-200">
              {user ? (
                <>
                  <div className="flex items-center space-x-2">
                    <div className="h-8 w-8 rounded-full bg-primary-100 flex items-center justify-center">
                      <span className="text-sm font-medium text-primary-700">{user.full_name.charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="hidden sm:block leading-tight">
                      <div className="text-sm font-medium text-slate-700">{user.full_name}</div>
                      <div className="text-xs text-slate-400 capitalize">{user.roles.map((r) => (r === 'super_admin' ? 'Super Admin' : r)).join(', ')}</div>
                    </div>
                  </div>
                  <button
                    onClick={async () => {
                      await logout()
                      navigate('/')
                    }}
                    className="text-sm font-medium text-slate-600 hover:text-slate-900 flex items-center space-x-1.5"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                  </button>
                </>
              ) : (
                <div className="flex items-center space-x-3">
                  <Link to="/login" className="text-sm font-medium text-slate-600 hover:text-slate-900">Sign in</Link>
                  <Link to="/login" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 transition-colors">
                    Get Started
                  </Link>
                </div>
              )}
            </div>
          </div>

          <div className="md:hidden">
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="inline-flex items-center justify-center p-2 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              aria-expanded={mobileOpen}
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden py-4 space-y-2">
            {visibleLinks.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center space-x-3 px-3 py-2 rounded-lg text-base font-medium ${
                  location.pathname.startsWith(link.href) ? 'bg-primary-50 text-primary-700' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <link.icon className="h-5 w-5" />
                <span>{link.label}</span>
              </Link>
            ))}
            <hr className="my-2 border-slate-200" />
            {user ? (
              <button
                onClick={async () => {
                  await logout()
                  navigate('/')
                  setMobileOpen(false)
                }}
                className="flex w-full items-center space-x-3 px-3 py-2 text-left text-base font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                <LogOut className="h-5 w-5" />
                <span>Sign out</span>
              </button>
            ) : (
              <div className="space-y-2">
                <Link to="/login" onClick={() => setMobileOpen(false)} className="block w-full text-center px-4 py-2 text-base font-medium text-slate-600 rounded-lg border border-slate-300">Sign in</Link>
                <Link to="/login" onClick={() => setMobileOpen(false)} className="block w-full text-center rounded-lg bg-primary-600 px-4 py-2 text-base font-medium text-white">Get Started</Link>
              </div>
            )}
          </div>
        )}
      </nav>
    </header>
  )
}

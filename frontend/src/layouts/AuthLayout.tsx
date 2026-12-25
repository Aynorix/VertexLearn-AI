import { Link, Outlet, useLocation } from 'react-router-dom'
import { GraduationCap } from 'lucide-react'

export default function AuthLayout() {
  const location = useLocation()
  const isLanding = location.pathname === '/'

  if (isLanding) {
    return <Outlet />
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex min-h-screen flex-col justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <Link to="/" className="flex justify-center mb-6">
            <div className="h-12 w-12 rounded-xl bg-primary-600 flex items-center justify-center shadow-sm">
              <GraduationCap className="h-7 w-7 text-white" />
            </div>
          </Link>
          <Outlet />
        </div>
      </div>
    </div>
  )
}

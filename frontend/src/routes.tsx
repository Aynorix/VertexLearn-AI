import { Navigate, Outlet, RouteObject, useLocation } from 'react-router-dom'
import AuthLayout from './layouts/AuthLayout'
import AppLayout from './layouts/AppLayout'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Register from './pages/Register'
import Catalog from './pages/Catalog'
import StudentDashboard from './pages/student/Dashboard'
import StudentCoursePlayer from './pages/student/CoursePlayer'
import StudentAiTutor from './pages/student/AiTutor'
import InstructorDashboard from './pages/instructor/Dashboard'
import InstructorCourseEditor from './pages/instructor/CourseEditor'
import AdminDashboard from './pages/admin/Dashboard'
import Uploads from './pages/Uploads'
import { useAuth } from './hooks/useAuth'

function PrivateLayout() {
  const { user } = useAuth()
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  return <Outlet />
}

function RoleGate({ roles, excludeRoles = [], children }: { roles: string[]; excludeRoles?: string[]; children: React.ReactNode }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (excludeRoles.some((r) => user.roles?.includes(r)) || !roles.some((r) => user.roles?.includes(r))) {
    return <Navigate to="/app/catalog" replace />
  }
  return <>{children}</>
}

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AuthLayout />,
    children: [
      { index: true, element: <Landing /> },
      { path: 'login', element: <Login /> },
      { path: 'register', element: <Register /> },
    ],
  },
  {
    path: '/app',
    element: <PrivateLayout />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/app/dashboard" replace /> },
          { path: 'catalog', element: <Catalog /> },
          {
            path: 'uploads',
            element: (
              <RoleGate roles={['student', 'instructor']} excludeRoles={['super_admin']}>
                <Uploads />
              </RoleGate>
            ),
          },
          { path: 'courses/:courseId', element: <StudentCoursePlayer /> },
          {
            path: 'courses/:courseId/tutor',
            element: (
              <RoleGate roles={['student', 'instructor']}>
                <StudentAiTutor />
              </RoleGate>
            ),
          },
          {
            path: 'dashboard',
            element: (
              <RoleGate roles={['student']}>
                <StudentDashboard />
              </RoleGate>
            ),
          },
          {
            path: 'instructor',
            element: (
              <RoleGate roles={['instructor', 'super_admin']}>
                <InstructorDashboard />
              </RoleGate>
            ),
          },
          {
            path: 'instructor/courses/new',
            element: (
              <RoleGate roles={['instructor', 'super_admin']}>
                <InstructorCourseEditor />
              </RoleGate>
            ),
          },
          {
            path: 'instructor/courses/:courseId/edit',
            element: (
              <RoleGate roles={['instructor', 'super_admin']}>
                <InstructorCourseEditor />
              </RoleGate>
            ),
          },
          {
            path: 'admin',
            element: (
              <RoleGate roles={['super_admin']}>
                <AdminDashboard />
              </RoleGate>
            ),
          },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]

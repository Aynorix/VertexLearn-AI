import { useAuthStore } from '../store/auth'
import { authApi } from '../services/api'

export function useAuth() {
  const { user, token, loading } = useAuthStore()

  async function login(email: string, password: string) {
    const res = await authApi.login({ email, password })
    useAuthStore.getState().setUser(res.user)
    useAuthStore.getState().setTokens(res.accessToken, res.refreshToken)
    return res.user
  }

  async function register(full_name: string, email: string, password: string) {
    const res = await authApi.register({ full_name, email, password })
    useAuthStore.getState().setUser(res.user)
    useAuthStore.getState().setTokens(res.accessToken, res.refreshToken)
    return res.user
  }

  async function logout() {
    const { refreshToken } = useAuthStore.getState()
    try {
      await authApi.logout(refreshToken)
    } catch {
      /* best-effort — always clear locally */
    }
    useAuthStore.getState().logout()
  }

  const hasRole = (role: string) => !!user?.roles?.includes(role)

  const homePath = () => {
    // Read the live store so this works right after login in the same handler.
    const roles = useAuthStore.getState().user?.roles || []
    const has = (role: string) => roles.includes(role)
    if (has('super_admin') && !has('student') && !has('instructor')) return '/app/admin'
    if (has('instructor') && !has('student')) return '/app/instructor'
    return '/app/dashboard'
  }

  return { user, token, loading, login, register, logout, hasRole, homePath }
}

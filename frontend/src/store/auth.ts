import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { User } from '../types'

interface AuthState {
  user: User | null
  token: string | null
  refreshToken: string | null
  loading: boolean
  setUser: (user: User | null) => void
  setTokens: (accessToken: string, refreshToken: string) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      refreshToken: null,
      loading: false,
      setUser: (user) => set({ user }),
      setTokens: (accessToken, refreshToken) => set({ token: accessToken, refreshToken }),
      logout: () => set({ user: null, token: null, refreshToken: null }),
    }),
    { name: 'vertexlearn-auth' },
  ),
)

export const useAuthStoreApi = () => useAuthStore.getState()

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ApiError, apiPost, clearTokens, getRefreshToken, setTokens } from '@/lib/api'
import type { UserRole } from '@/types'

/* One definition of the role union for the whole app. */
export type { UserRole }

export interface User {
  id: string
  userId?: string
  name: string
  email: string
  role: UserRole
  avatar?: string
  department?: string
  position?: string
  employeeId?: string
  status?: string
  mustChangePassword?: boolean
  companyName?: string
  companyId?: string
  companyLogo?: string
  primaryColor?: string
}

interface LoginResponse {
  token: string
  refreshToken: string
  user: User
}

interface AuthState {
  user: User | null
  token: string | null
  loading: boolean
  error: string | null
  signIn: (email: string, password: string) => Promise<User>
  signOut: () => Promise<void>
  setUser: (user: User | null) => void
  /** Used by the quick-login demo buttons and tests. */
  login: (user: User, token: string) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      loading: false,
      error: null,

      signIn: async (email, password) => {
        set({ loading: true, error: null })
        try {
          /* Optional company selector from a tenant-specific login link. */
          const tenant = typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('tenant')?.trim() || undefined
            : undefined
          const data = await apiPost<LoginResponse>('/auth/login', {
            email: email.trim().toLowerCase(),
            password,
            ...(tenant ? { tenant } : {}),
          })
          setTokens(data.token, data.refreshToken)
          set({ user: data.user, token: data.token, loading: false, error: null })
          return data.user
        } catch (error) {
          const message =
            error instanceof ApiError ? error.message : 'تعذّر تسجيل الدخول، حاول مرة أخرى'
          set({ loading: false, error: message })
          throw error
        }
      },

      signOut: async () => {
        const refreshToken = getRefreshToken()
        try {
          if (refreshToken) {
            await apiPost('/auth/logout', { refreshToken })
          }
        } catch {
          /* best effort */
        }
        clearTokens()
        set({ user: null, token: null, error: null })
      },

      setUser: user => {
        if (!user) {
          set({ user: null, token: null })
          return
        }
        set(state => ({ user, token: state.token }))
      },

      login: (user, token) => {
        setTokens(token, null)
        set({ user, token })
      },

      logout: () => {
        const refreshToken = getRefreshToken()
        if (refreshToken) {
          void apiPost('/auth/logout', { refreshToken }).catch(() => undefined)
        }
        clearTokens()
        set({ user: null, token: null })
      },
    }),
    {
      name: 'hr-auth',
      version: 2,
      partialize: state => ({ user: state.user, token: state.token }),
    },
  ),
)

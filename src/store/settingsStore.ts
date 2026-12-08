import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { apiGet, apiPatch } from '@/lib/api'
import { useAuthStore } from '@/store/authStore'

/* ════════════════════════════════════════
   SETTINGS STORE
   Company profile + branding + notification
   preferences, persisted on the tenant row.
   ════════════════════════════════════════ */

export interface CompanySettings {
  name: string
  email: string
  phone: string
  website: string
}

export interface BrandingSettings {
  logoDataUrl: string
  primaryColor: string
}

export const DEFAULT_TENANT_ID = 'demo'
export const DEFAULT_BRANDING: BrandingSettings = {
  logoDataUrl: '',
  primaryColor: '#7c3aed',
}

const defaultCompany: CompanySettings = {
  name: '',
  email: '',
  phone: '',
  website: '',
}

interface SettingsState {
  company: CompanySettings
  notifications: boolean[]
  brandingByCompany: Record<string, BrandingSettings>
  loading: boolean
  fetchSettings: () => Promise<void>
  saveCompany: (company: CompanySettings) => void
  saveBranding: (companyId: string, branding: BrandingSettings) => void
  toggleNotification: (index: number) => void
  reset: () => Promise<void>
}

const tenantKey = () =>
  useAuthStore.getState().user?.companyId ?? DEFAULT_TENANT_ID

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      company: defaultCompany,
      notifications: [true, true, false],
      brandingByCompany: {},
      loading: false,

      fetchSettings: async () => {
        set({ loading: true })
        try {
          const data = await apiGet<{
            company: CompanySettings
            branding: BrandingSettings
            notifications: boolean[]
          }>('/settings')
          set(state => ({
            company: data.company,
            notifications: data.notifications?.length ? data.notifications : state.notifications,
            brandingByCompany: {
              ...state.brandingByCompany,
              [tenantKey()]: data.branding,
            },
          }))
        } finally {
          set({ loading: false })
        }
      },

      saveCompany: company => {
        set({ company })
        void apiPatch('/settings', { company }).catch(() => undefined)
      },

      saveBranding: (companyId, branding) => {
        set(state => ({
          brandingByCompany: { ...state.brandingByCompany, [companyId]: branding },
        }))
        void apiPatch('/settings', { branding }).catch(() => undefined)
      },

      toggleNotification: index => {
        const next = get().notifications.map((value, i) => (i === index ? !value : value))
        set({ notifications: next })
        void apiPatch('/settings', { notifications: next }).catch(() => undefined)
      },

      reset: async () => {
        await get().fetchSettings()
      },
    }),
    {
      name: 'hr-settings',
      version: 3,
      partialize: state => ({
        company: state.company,
        notifications: state.notifications,
        brandingByCompany: state.brandingByCompany,
      }),
    },
  ),
)

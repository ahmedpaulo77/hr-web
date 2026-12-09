import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { setRequestTypes } from '@/data/requestTypes'
import type { FormField, RequestType } from '@/data/requestTypes'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'
import { useAuthStore } from '@/store/authStore'

/* ════════════════════════════════════════
   REQUEST TYPES STORE
   ────────────────────────────────────────
   The catalogue lives in the database now.
   The admin dashboard mutates it through
   the API and the store caches the result
   for forms and details screens.
   ════════════════════════════════════════ */

type ServerType = RequestType & { enabled?: boolean }

const sync = (types: RequestType[]) => setRequestTypes(types)

interface RequestTypesState {
  types: RequestType[]
  disabledIds: string[]
  loading: boolean
  error: string | null
  fetchTypes: () => Promise<void>
  addType: (type: RequestType) => Promise<void>
  updateType: (id: string, patch: Partial<RequestType>) => Promise<void>
  removeType: (id: string) => Promise<void>
  addField: (typeId: string, field: FormField) => Promise<void>
  updateField: (typeId: string, fieldId: string, patch: Partial<FormField>) => Promise<void>
  removeField: (typeId: string, fieldId: string) => Promise<void>
  toggle: (id: string) => Promise<void>
  reset: () => Promise<void>
}

const encode = (value: string) => encodeURIComponent(value)

export const useRequestTypesStore = create<RequestTypesState>()(
  persist(
    (set, get) => ({
      types: [],
      disabledIds: [],
      loading: false,
      error: null,

      fetchTypes: async () => {
        set({ loading: true })
        try {
          const data = await apiGet<{ types: ServerType[] }>('/request-types')
          sync(data.types)
          set({
            types: data.types,
            disabledIds: data.types.filter(type => type.enabled === false).map(type => type.id),
            error: null,
          })
        } catch (error) {
          set({ error: (error as Error).message })
        } finally {
          set({ loading: false })
        }
      },

      addType: async type => {
        try {
          await apiPost('/request-types', {
            id: type.id,
            title: type.title,
            description: type.description,
            color: type.color,
            category: type.category,
            fields: type.fields,
            attachments: type.attachments,
            approvalFlow: type.approvalFlow,
            roles: type.roles,
          })
          await get().fetchTypes()
        } catch (error) {
          set({ error: (error as Error).message })
        }
      },

      updateType: async (id, patch) => {
        try {
          await apiPatch(`/request-types/${encode(id)}`, {
            title: patch.title,
            description: patch.description,
            color: patch.color,
            category: patch.category,
            fields: patch.fields,
            attachments: patch.attachments,
            approvalFlow: patch.approvalFlow,
            roles: patch.roles,
          })
          await get().fetchTypes()
        } catch (error) {
          set({ error: (error as Error).message })
        }
      },

      removeType: async id => {
        try {
          await apiDelete(`/request-types/${encode(id)}`)
          const next = get().types.filter(type => type.id !== id)
          sync(next)
          set(state => ({
            types: next,
            disabledIds: state.disabledIds.filter(item => item !== id),
          }))
        } catch (error) {
          set({ error: (error as Error).message })
        }
      },

      addField: async (typeId, field) => {
        try {
          await apiPost(`/request-types/${encode(typeId)}/fields`, field)
          await get().fetchTypes()
        } catch (error) {
          set({ error: (error as Error).message })
        }
      },

      updateField: async (typeId, fieldId, patch) => {
        try {
          await apiPatch(`/request-types/${encode(typeId)}/fields/${encode(fieldId)}`, patch)
          await get().fetchTypes()
        } catch (error) {
          set({ error: (error as Error).message })
        }
      },

      removeField: async (typeId, fieldId) => {
        try {
          await apiDelete(`/request-types/${encode(typeId)}/fields/${encode(fieldId)}`)
          await get().fetchTypes()
        } catch (error) {
          set({ error: (error as Error).message })
        }
      },

      toggle: async id => {
        set(state => ({
          disabledIds: state.disabledIds.includes(id)
            ? state.disabledIds.filter(item => item !== id)
            : [...state.disabledIds, id],
        }))
        try {
          await apiPost(`/request-types/${encode(id)}/toggle`)
        } catch (error) {
          set({ error: (error as Error).message })
          await get().fetchTypes()
        }
      },

      reset: async () => {
        await get().fetchTypes()
      },
    }),
    {
      name: 'hr-request-types',
      version: 6,
      partialize: state => ({ types: state.types, disabledIds: state.disabledIds }),
      onRehydrateStorage: () => state => {
        if (state) sync(state.types)
      },
    },
  ),
)

sync(useRequestTypesStore.getState().types)

/** The catalogue filtered by the admin's enabled/disabled settings. */
export const useAvailableRequestTypes = () => {
  const types = useRequestTypesStore(s => s.types)
  const disabledIds = useRequestTypesStore(s => s.disabledIds)
  const role = useAuthStore(s => s.user?.role ?? 'employee')
  /* Platform admins never submit company requests; treat them as `admin` so the
     catalogue still resolves instead of matching nothing. */
  const staffRole = role === 'platform_admin' ? 'admin' : role
  return types.filter(t =>
    !disabledIds.includes(t.id) && (!t.roles || t.roles.includes(staffRole)),
  )
}

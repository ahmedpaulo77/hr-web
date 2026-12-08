import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'
import type { Actor, NewRequestInput, RequestRecord, RequestStatus } from '@/types'

/* â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ
   REQUESTS STORE
   â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
   Write-through cache in front of the API.
   Every action talks to the backend and
   replaces the affected row with the server
   response, so approvals/leave effects stay
   authoritative on the server.
   â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */

interface RequestsState {
  requests: RequestRecord[]
  loading: boolean
  error: string | null
  fetchRequests: () => Promise<void>
  addRequest: (input: NewRequestInput) => Promise<RequestRecord>
  updateRequest: (id: string, values: RequestRecord['values'], actor: Actor) => Promise<void>
  setStatus: (id: string, status: RequestStatus, actor: Actor, note?: string) => Promise<void>
  approve: (id: string, actor: Actor) => Promise<void>
  reject: (id: string, actor: Actor, reason: string) => Promise<void>
  cancel: (id: string, actor: Actor) => Promise<void>
  reset: () => Promise<void>
  clearAll: () => Promise<void>
}

export const useRequestsStore = create<RequestsState>()(
  persist(
    (set, get) => {
      const replace = (request: RequestRecord) =>
        set(state => ({
          requests: state.requests.map(row => (row.id === request.id ? request : row)),
        }))

      return {
        requests: [],
        loading: false,
        error: null,

        fetchRequests: async () => {
          set({ loading: true })
          try {
            const data = await apiGet<{ requests: RequestRecord[] }>('/requests')
            set({ requests: data.requests, error: null })
          } catch (error) {
            set({ error: (error as Error).message })
          } finally {
            set({ loading: false })
          }
        },

        addRequest: async input => {
          const data = await apiPost<{ request: RequestRecord }>('/requests', {
            typeId: input.typeId,
            values: input.values,
            approvalFlow: input.approvalFlow,
            attachmentIds: input.attachments.map(attachment => attachment.id),
          })
          set(state => ({ requests: [data.request, ...state.requests] }))
          return data.request
        },

        updateRequest: async (id, values) => {
          const data = await apiPatch<{ request: RequestRecord }>(`/requests/${id}`, { values })
          replace(data.request)
        },

        setStatus: async (id, status, _actor, note) => {
          const data = await apiPost<{ request: RequestRecord }>(`/requests/${id}/status`, {
            status,
            note,
          })
          replace(data.request)
        },

        approve: async (id, _actor) => {
          try {
            const data = await apiPost<{ request: RequestRecord }>(`/requests/${id}/approve`)
            replace(data.request)
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },

        reject: async (id, _actor, reason) => {
          try {
            const data = await apiPost<{ request: RequestRecord }>(`/requests/${id}/reject`, {
              reason,
            })
            replace(data.request)
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },

        cancel: async (id, _actor) => {
          try {
            const data = await apiPost<{ request: RequestRecord }>(`/requests/${id}/cancel`)
            replace(data.request)
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },

        reset: async () => {
          await get().fetchRequests()
        },

        clearAll: async () => {
          try {
            await apiDelete('/requests')
            set({ requests: [] })
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },
      }
    },
    {
      name: 'hr-requests',
      version: 4,
      partialize: state => ({ requests: state.requests }),
    },
  ),
)

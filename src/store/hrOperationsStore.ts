import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { apiDelete, apiGet, apiPost, apiPut } from '@/lib/api'

export type AttendanceStatus = 'present' | 'shortage' | 'absent' | 'leave' | 'missing-punch' | 'scheduled'

export interface AttendanceEntry {
  id: string
  employeeId: string
  date: string
  status: AttendanceStatus
  shift: string
  checkIn?: string
  checkOut?: string
  shortageMinutes: number
}

export interface LeaveBalance {
  entitled: number
  used: number
  sold: number
  donated: number
  received: number
}

export interface EmployeeDocument {
  id: string
  employeeId: string
  category: string
  name: string
  type: string
  size: number
  uploadedAt: string
}

type LeaveEffect = 'annual' | 'sale' | 'donation'

const defaultBalance: LeaveBalance = {
  entitled: 30,
  used: 8,
  sold: 0,
  donated: 0,
  received: 0,
}

interface HrOperationsState {
  balances: Record<string, LeaveBalance>
  attendance: AttendanceEntry[]
  documents: Record<string, EmployeeDocument[]>
  appliedLeaveRequestIds: string[]
  loading: boolean
  fetchAll: () => Promise<void>
  updateBalance: (employeeId: string, update: (balance: LeaveBalance) => LeaveBalance) => void
  recordAnnualLeave: (employeeId: string, days: number) => void
  recordLeaveSale: (employeeId: string, days: number) => void
  transferLeave: (fromId: string, toId: string, days: number) => void
  applyApprovedLeave: (requestId: string, employeeId: string, effect: LeaveEffect, days: number, recipientId?: string) => void
  ensureAttendance: (employeeIds: string[]) => void
  addDocument: (document: EmployeeDocument) => void
  removeDocument: (employeeId: string, documentId: string) => void
  reset: () => Promise<void>
  clearAll: () => Promise<void>
}

export const useHrOperationsStore = create<HrOperationsState>()(
  persist(
    (set, get) => ({
      balances: {},
      attendance: [],
      documents: {},
      appliedLeaveRequestIds: [],
      loading: false,

      fetchAll: async () => {
        set({ loading: true })
        try {
          const [balances, attendance, documents] = await Promise.all([
            apiGet<{ balances: Record<string, LeaveBalance> }>('/hr/balances'),
            apiGet<{ attendance: AttendanceEntry[] }>('/hr/attendance'),
            apiGet<{ documents: Record<string, EmployeeDocument[]> }>('/hr/documents'),
          ])
          set({
            balances: balances.balances,
            attendance: attendance.attendance,
            documents: documents.documents,
          })
        } finally {
          set({ loading: false })
        }
      },

      updateBalance: (employeeId, update) => {
        const current = get().balances[employeeId] ?? { ...defaultBalance }
        const next = update(current)
        set(state => ({ balances: { ...state.balances, [employeeId]: next } }))
        void apiPut(`/hr/balances/${employeeId}`, next)
          .then(data => {
            const saved = (data as { balance?: LeaveBalance }).balance
            if (saved) {
              set(state => ({ balances: { ...state.balances, [employeeId]: saved } }))
            }
          })
          .catch(() => undefined)
      },

      recordAnnualLeave: (employeeId, days) =>
        get().updateBalance(employeeId, balance => ({
          ...balance,
          used: balance.used + Math.max(0, days),
        })),

      recordLeaveSale: (employeeId, days) =>
        get().updateBalance(employeeId, balance => ({
          ...balance,
          sold: balance.sold + Math.max(0, days),
        })),

      transferLeave: (fromId, toId, days) => {
        if (!toId || fromId === toId || days <= 0) return
        get().updateBalance(fromId, balance => ({ ...balance, donated: balance.donated + days }))
        get().updateBalance(toId, balance => ({ ...balance, received: balance.received + days }))
      },

      applyApprovedLeave: (requestId, _employeeId, _effect, _days, _recipientId) => {
        set(state =>
          state.appliedLeaveRequestIds.includes(requestId)
            ? state
            : { appliedLeaveRequestIds: [...state.appliedLeaveRequestIds, requestId] },
        )
      },

      ensureAttendance: () => {
        /* Attendance rows are created by the backend seed / HR. Nothing to generate client-side. */
      },

      addDocument: document =>
        set(state => ({
          documents: {
            ...state.documents,
            [document.employeeId]: [
              ...(state.documents[document.employeeId] ?? []).filter(item => item.id !== document.id),
              document,
            ],
          },
        })),

      removeDocument: (employeeId, documentId) => {
        set(state => ({
          documents: {
            ...state.documents,
            [employeeId]: (state.documents[employeeId] ?? []).filter(
              document => document.id !== documentId,
            ),
          },
        }))
        void apiDelete(`/hr/documents/${documentId}`).catch(() => undefined)
      },

      reset: async () => {
        await get().fetchAll()
      },

      clearAll: async () => {
        try {
          await apiPost('/hr/clear-demo')
        } catch {
          /* keep the UI responsive */
        }
        set({
          balances: {},
          attendance: [],
          documents: {},
          appliedLeaveRequestIds: [],
        })
      },
    }),
    {
      name: 'hr-operations',
      version: 2,
      partialize: state => ({
        balances: state.balances,
        attendance: state.attendance,
        documents: state.documents,
      }),
    },
  ),
)

export const getDefaultLeaveBalance = () => ({ ...defaultBalance })

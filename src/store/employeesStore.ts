import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { setEmployees } from '@/data/employees'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'
import type { Dependent, Employee } from '@/types'

/* ════════════════════════════════════════
   EMPLOYEES STORE
   ────────────────────────────────────────
   The backend is the source of truth. The
   store keeps a local cache for the UI and
   mirrors it into `data/employees` so the
   framework-free helpers keep working.
   ════════════════════════════════════════ */

const sync = (list: Employee[]) => setEmployees(list)

export type NewEmployee = Omit<Employee, 'id' | 'dependents'> & {
  dependents?: Dependent[]
  password?: string
}

const clean = (value?: string | null) => value?.trim() ?? ''

export interface ImportRow {
  name: string
  email: string
  employeeNumber: string
  department: string
  position: string
  location?: string
  nationality?: string
  hireDate?: string
  monthlySalary?: number
  role?: 'employee' | 'manager' | 'admin'
}

export interface ImportCredential {
  name: string
  email: string
  employeeNumber: string
  temporaryPassword: string
}

interface EmployeesState {
  employees: Employee[]
  loading: boolean
  error: string | null
  fetchEmployees: () => Promise<void>
  addEmployee: (input: NewEmployee) => Promise<{ employee: Employee; temporaryPassword?: string } | null>
  importEmployees: (rows: ImportRow[]) => Promise<{ count: number; credentials: ImportCredential[] } | null>
  resetPassword: (id: string) => Promise<string | null>
  updateEmployee: (id: string, patch: Partial<Employee>) => Promise<void>
  removeEmployee: (id: string) => Promise<void>
  toggleStatus: (id: string) => Promise<void>
  reset: () => Promise<void>
  keepOnly: (emails: string[]) => Promise<void>
}

export const useEmployeesStore = create<EmployeesState>()(
  persist(
    (set, get) => {
      const apply = (list: Employee[]) => {
        sync(list)
        set({ employees: list })
      }

      return {
        employees: [],
        loading: false,
        error: null,

        fetchEmployees: async () => {
          set({ loading: true })
          try {
            const data = await apiGet<{ employees: Employee[] }>('/employees')
            apply(data.employees)
            set({ error: null })
          } catch (error) {
            set({ error: (error as Error).message })
          } finally {
            set({ loading: false })
          }
        },

        addEmployee: async input => {
          try {
            const data = await apiPost<{ employee: Employee; temporaryPassword?: string }>(
              '/employees',
              {
                name: clean(input.name),
                email: clean(input.email).toLowerCase(),
                employeeNumber: clean(input.employeeNumber),
                department: clean(input.department),
                position: clean(input.position),
                location: clean(input.location),
                nationality: clean(input.nationality),
                hireDate: input.hireDate,
                monthlySalary: input.monthlySalary ?? undefined,
                managerId: input.managerId || null,
                role: input.role,
                status: input.status,
                password: input.password,
                dependents: input.dependents?.length ? input.dependents : undefined,
              },
            )
            await get().fetchEmployees()
            return { employee: data.employee, temporaryPassword: data.temporaryPassword }
          } catch (error) {
            set({ error: (error as Error).message })
            return null
          }
        },

        importEmployees: async rows => {
          try {
            const data = await apiPost<{ ok: boolean; count: number; credentials: ImportCredential[] }>(
              '/employees/import',
              { rows },
            )
            await get().fetchEmployees()
            return { count: data.count, credentials: data.credentials }
          } catch (error) {
            set({ error: (error as Error).message })
            return null
          }
        },

        resetPassword: async id => {
          try {
            const data = await apiPost<{ temporaryPassword: string }>(
              `/employees/${id}/reset-password`,
            )
            return data.temporaryPassword
          } catch (error) {
            set({ error: (error as Error).message })
            return null
          }
        },

        updateEmployee: async (id, patch) => {
          try {
            await apiPatch(`/employees/${id}`, {
              name: patch.name,
              email: patch.email?.toLowerCase(),
              employeeNumber: patch.employeeNumber,
              department: patch.department,
              position: patch.position,
              location: patch.location,
              nationality: patch.nationality,
              hireDate: patch.hireDate,
              monthlySalary: patch.monthlySalary,
              managerId: patch.managerId === undefined ? undefined : patch.managerId,
              role: patch.role,
              status: patch.status,
            })
            await get().fetchEmployees()
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },

        removeEmployee: async id => {
          try {
            await apiDelete(`/employees/${id}`)
            await get().fetchEmployees()
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },

        toggleStatus: async id => {
          try {
            await apiPost(`/employees/${id}/status`)
            await get().fetchEmployees()
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },

        reset: async () => {
          await get().fetchEmployees()
        },

        keepOnly: async emails => {
          try {
            await apiPost('/employees/keep-only', { emails })
            await get().fetchEmployees()
          } catch (error) {
            set({ error: (error as Error).message })
          }
        },
      }
    },
    {
      name: 'hr-employees',
      version: 3,
      partialize: state => ({ employees: state.employees }),
      onRehydrateStorage: () => state => {
        if (state) sync(state.employees)
      },
    },
  ),
)

sync(useEmployeesStore.getState().employees)

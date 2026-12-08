import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { apiDelete, apiPost } from '@/lib/api'
import { useEmployeesStore } from '@/store/employeesStore'
import type { Dependent } from '@/types'

/* Registered dependents per employee.
   Medical-insurance requests can only pick from this list. */

const fromEmployees = () =>
  Object.fromEntries(
    useEmployeesStore.getState().employees.map(employee => [employee.id, employee.dependents]),
  )

interface DependentsState {
  byEmployee: Record<string, Dependent[]>
  syncFromEmployees: () => void
  add: (employeeId: string, dependent: Omit<Dependent, 'id'>) => Dependent
  remove: (employeeId: string, dependentId: string) => void
  list: (employeeId?: string | null) => Dependent[]
  reset: () => void
  clearAll: () => void
}

export const useDependentsStore = create<DependentsState>()(
  persist(
    (set, get) => ({
      byEmployee: {},

      syncFromEmployees: () => set({ byEmployee: fromEmployees() }),

      add: (employeeId, dependent) => {
        const optimistic: Dependent = {
          ...dependent,
          id: `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        }
        set(state => ({
          byEmployee: {
            ...state.byEmployee,
            [employeeId]: [...(state.byEmployee[employeeId] ?? []), optimistic],
          },
        }))

        void apiPost<{ dependent: Dependent }>(`/employees/${employeeId}/dependents`, {
          name: dependent.name,
          fatherName: dependent.fatherName,
          grandfatherName: dependent.grandfatherName,
          localName: dependent.localName,
          relation: dependent.relation,
          birthDate: dependent.birthDate,
          gender: dependent.gender,
          idNumber: dependent.idNumber,
          emergencyContactName: dependent.emergencyContactName,
          emergencyContactPhone: dependent.emergencyContactPhone,
          email: dependent.email || undefined,
          phone: dependent.phone,
          address: dependent.address,
        })
          .then(({ dependent: saved }) => {
            set(state => ({
              byEmployee: {
                ...state.byEmployee,
                [employeeId]: (state.byEmployee[employeeId] ?? []).map(item =>
                  item.id === optimistic.id ? saved : item,
                ),
              },
            }))
          })
          .catch(() => {
            set(state => ({
              byEmployee: {
                ...state.byEmployee,
                [employeeId]: (state.byEmployee[employeeId] ?? []).filter(
                  item => item.id !== optimistic.id,
                ),
              },
            }))
          })

        return optimistic
      },

      remove: (employeeId, dependentId) => {
        set(state => ({
          byEmployee: {
            ...state.byEmployee,
            [employeeId]: (state.byEmployee[employeeId] ?? []).filter(
              dependent => dependent.id !== dependentId,
            ),
          },
        }))
        void apiDelete(`/employees/${employeeId}/dependents/${dependentId}`).catch(() => {
          set({ byEmployee: fromEmployees() })
        })
      },

      list: employeeId => (employeeId ? get().byEmployee[employeeId] ?? [] : []),

      reset: () => set({ byEmployee: fromEmployees() }),

      clearAll: () => set({ byEmployee: {} }),
    }),
    {
      name: 'hr-dependents',
      version: 2,
      partialize: state => ({ byEmployee: state.byEmployee }),
    },
  ),
)

/** Keep the cache in sync whenever the directory changes. */
useEmployeesStore.subscribe(state => {
  useDependentsStore.setState({ byEmployee: fromEmployees() })
})

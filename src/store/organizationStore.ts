import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api'
import { useEmployeesStore } from '@/store/employeesStore'

const unique = (values: string[]) => [...new Set(values.filter(Boolean))]
const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ')
const encode = (value: string) => encodeURIComponent(value)

interface OrganizationState {
  departments: string[]
  positions: string[]
  loading: boolean
  fetchCatalog: () => Promise<void>
  addDepartment: (name: string) => boolean
  renameDepartment: (oldName: string, newName: string) => boolean
  removeDepartment: (name: string) => boolean
  addPosition: (name: string) => boolean
  renamePosition: (oldName: string, newName: string) => boolean
  removePosition: (name: string) => boolean
  reset: () => Promise<void>
}

export const useOrganizationStore = create<OrganizationState>()(
  persist(
    (set, get) => {
      const renameOnEmployees = (field: 'department' | 'position', from: string, to: string) => {
        useEmployeesStore.getState().employees
          .filter(employee => employee[field] === from)
          .forEach(employee => {
            void useEmployeesStore.getState().updateEmployee(employee.id, { [field]: to })
          })
      }

      const refresh = () => {
        void get().fetchCatalog()
        void useEmployeesStore.getState().fetchEmployees()
      }

      return {
        departments: [],
        positions: [],
        loading: false,

        fetchCatalog: async () => {
          set({ loading: true })
          try {
            const data = await apiGet<{ departments: string[]; positions: string[] }>('/organization')
            set({
              departments: unique(data.departments),
              positions: unique(data.positions),
            })
          } finally {
            set({ loading: false })
          }
        },

        addDepartment: name => {
          const value = cleanName(name)
          if (!value || get().departments.some(item => item.toLowerCase() === value.toLowerCase())) {
            return false
          }
          set(state => ({ departments: [...state.departments, value] }))
          void apiPost('/organization/departments', { name: value }).catch(refresh)
          return true
        },

        renameDepartment: (oldName, newName) => {
          const value = cleanName(newName)
          const { departments } = get()
          if (
            !value ||
            !departments.includes(oldName) ||
            departments.some(item => item !== oldName && item.toLowerCase() === value.toLowerCase())
          ) {
            return false
          }
          set({ departments: departments.map(item => (item === oldName ? value : item)) })
          renameOnEmployees('department', oldName, value)
          void apiPatch(`/organization/departments/${encode(oldName)}`, { name: value }).catch(refresh)
          return true
        },

        removeDepartment: name => {
          if (useEmployeesStore.getState().employees.some(employee => employee.department === name)) {
            return false
          }
          set(state => ({ departments: state.departments.filter(item => item !== name) }))
          void apiDelete(`/organization/departments/${encode(name)}`).catch(refresh)
          return true
        },

        addPosition: name => {
          const value = cleanName(name)
          if (!value || get().positions.some(item => item.toLowerCase() === value.toLowerCase())) {
            return false
          }
          set(state => ({ positions: [...state.positions, value] }))
          void apiPost('/organization/positions', { name: value }).catch(refresh)
          return true
        },

        renamePosition: (oldName, newName) => {
          const value = cleanName(newName)
          const { positions } = get()
          if (
            !value ||
            !positions.includes(oldName) ||
            positions.some(item => item !== oldName && item.toLowerCase() === value.toLowerCase())
          ) {
            return false
          }
          set({ positions: positions.map(item => (item === oldName ? value : item)) })
          renameOnEmployees('position', oldName, value)
          void apiPatch(`/organization/positions/${encode(oldName)}`, { name: value }).catch(refresh)
          return true
        },

        removePosition: name => {
          if (useEmployeesStore.getState().employees.some(employee => employee.position === name)) {
            return false
          }
          set(state => ({ positions: state.positions.filter(item => item !== name) }))
          void apiDelete(`/organization/positions/${encode(name)}`).catch(refresh)
          return true
        },

        reset: async () => {
          await get().fetchCatalog()
        },
      }
    },
    {
      name: 'hr-organization-catalog',
      version: 2,
      partialize: state => ({ departments: state.departments, positions: state.positions }),
    },
  ),
)

import { ApiError, apiGet } from '@/lib/api'
import { useAuthStore, type User } from '@/store/authStore'
import { useDependentsStore } from '@/store/dependentsStore'
import { useEmployeesStore } from '@/store/employeesStore'
import { useHrOperationsStore } from '@/store/hrOperationsStore'
import { useOrganizationStore } from '@/store/organizationStore'
import { useRequestTypesStore } from '@/store/requestTypesStore'
import { useRequestsStore } from '@/store/requestsStore'
import { useSettingsStore } from '@/store/settingsStore'

let started = false

/** Refresh every cached collection from the backend. */
export async function hydrateData() {
  await useEmployeesStore.getState().fetchEmployees()
  useDependentsStore.getState().syncFromEmployees()

  await Promise.allSettled([
    useOrganizationStore.getState().fetchCatalog(),
    useSettingsStore.getState().fetchSettings(),
    useRequestTypesStore.getState().fetchTypes(),
    useRequestsStore.getState().fetchRequests(),
    useHrOperationsStore.getState().fetchAll(),
  ])
}

/**
 * Runs once per page load: validates the stored session, refreshes the
 * current user, then loads the collections used across the app.
 */
export async function bootstrapSession(force = false) {
  if (started && !force) return
  started = true

  /* The session may be replaced by a fresh login while this request is in
     flight. Only clear the session if the user has not changed since. */
  const expectedUserId = useAuthStore.getState().user?.id

  try {
    const data = await apiGet<{ user: User }>('/auth/me')
    useAuthStore.getState().setUser(data.user)

    /* The platform area reads its own endpoints; company collections would
       only load the demo tenant the owner account happens to belong to. */
    if (data.user.role === 'platform_admin') return

    /* A forced password change blocks every company endpoint, so there is
       nothing to hydrate until the user picks a new password. */
    if (data.user.mustChangePassword) return
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      const currentUserId = useAuthStore.getState().user?.id
      if (!currentUserId || currentUserId === expectedUserId) {
        useAuthStore.getState().logout()
      }
      return
    }
    /* Network hiccup: keep the persisted user and work with cached data. */
  }

  await hydrateData()
}

export function resetSessionBootstrap() {
  started = false
}

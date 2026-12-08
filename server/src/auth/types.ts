import type { UserRole } from '../generated/prisma/client.js'

export type Role = UserRole

export interface AuthContext {
  userId: string
  tenantId: string
  role: Role
  employeeId: string | null
  email: string
  name: string
}

export interface JwtPayload {
  sub: string
  tenantId: string
  role: Role
  type: 'access' | 'refresh'
}

export interface RequestActor {
  id?: string
  userRole?: Role
  name: string
  role: string
}

export const ROLE_LABEL: Record<Role, string> = {
  EMPLOYEE: 'موظف',
  MANAGER: 'مدير',
  ADMIN: 'موارد بشرية',
  PLATFORM_ADMIN: 'مسؤول النظام',
}

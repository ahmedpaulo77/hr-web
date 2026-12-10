import type { FastifyInstance, FastifyRequest } from 'fastify'
import { prisma } from '../db.js'
import { AppError, forbidden, unauthorized } from '../errors.js'
import type { AuthContext, Role } from './types.js'

export function registerAuth(app: FastifyInstance) {
  app.decorate('authenticate', async (request: FastifyRequest) => {
    try {
      await request.jwtVerify()
    } catch {
      throw unauthorized('الجلسة غير صالحة أو منتهية')
    }

    const payload = request.user
    if (!payload || payload.type !== 'access') {
      throw unauthorized('توكن الدخول غير صالح')
    }

    const user = await prisma.user.findFirst({
      where: { id: payload.sub, tenantId: payload.tenantId },
      select: {
        id: true,
        tenantId: true,
        email: true,
        name: true,
        role: true,
        status: true,
        employeeId: true,
        mustChangePassword: true,
        tenant: { select: { status: true } },
      },
    })

    if (!user || user.status !== 'ACTIVE') {
      throw unauthorized('الحساب غير مفعّل')
    }
    if (user.tenant.status !== 'ACTIVE' && user.role !== 'PLATFORM_ADMIN') {
      throw new AppError(403, 'TENANT_SUSPENDED', 'حساب الشركة موقوف')
    }

    /* A temporary password only unlocks the change-password screen. Without
       this, an account created by HR could be used before the owner picks
       their own password. */
    if (user.mustChangePassword) {
      const path = (request.raw.url ?? '').split('?')[0]
      const allowed = new Set([
        '/api/auth/me',
        '/api/auth/change-password',
        '/api/auth/logout',
        '/api/auth/refresh',
      ])
      if (!allowed.has(path)) {
        throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'يجب تغيير كلمة المرور المؤقتة أولاً')
      }
    }

    const auth: AuthContext = {
      userId: user.id,
      tenantId: user.tenantId,
      role: user.role,
      employeeId: user.employeeId,
      email: user.email,
      name: user.name,
    }
    request.auth = auth
  })
}

export const requireRole =
  (...roles: Role[]) =>
  async (request: FastifyRequest) => {
    if (!request.auth) throw unauthorized()
    if (!roles.includes(request.auth.role)) throw forbidden()
  }

export const requireEmployee = async (request: FastifyRequest) => {
  if (!request.auth.employeeId) {
    throw forbidden('هذا الحساب غير مرتبط بملف موظف')
  }
}

export const canManageEmployee = (
  auth: AuthContext,
  targetEmployeeId: string,
  targetManagerId?: string | null,
) => {
  if (auth.role === 'ADMIN' || auth.role === 'PLATFORM_ADMIN') return true
  if (auth.employeeId === targetEmployeeId) return true
  return auth.role === 'MANAGER' && targetManagerId === auth.employeeId
}

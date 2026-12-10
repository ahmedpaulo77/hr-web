import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { env } from '../env.js'
import { AppError, badRequest, unauthorized } from '../errors.js'
import { audit } from '../lib/audit.js'
import { sha256 } from '../utils/crypto.js'
import { hashPassword, verifyPassword } from './password.js'
import { explicitTenantSlug } from './tenant.js'
import type { Role } from './types.js'

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
  tenant: z.string().trim().min(1).optional(),
})

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
})

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل'),
  /* Sent by the UI so the session that changed the password stays signed in. */
  refreshToken: z.string().min(10).optional(),
})

async function loadUserContext(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      tenant: true,
      employee: { include: { department: true, position: true } },
    },
  })
  if (!user) throw unauthorized('الحساب غير موجود')
  return user
}

type LoadedUser = Awaited<ReturnType<typeof loadUserContext>>

function userDto(user: LoadedUser) {
  return {
    /* The frontend keys everything by the employee id. */
    id: user.employeeId ?? user.id,
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role.toLowerCase(),
    status: user.status.toLowerCase(),
    mustChangePassword: user.mustChangePassword,
    department: user.employee?.department?.name ?? undefined,
    position: user.employee?.position?.name ?? undefined,
    employeeId: user.employeeId ?? undefined,
    companyId: user.tenant.slug,
    companyName: user.tenant.name,
    companyLogo: user.tenant.logoDataUrl ?? undefined,
    primaryColor: user.tenant.primaryColor,
  }
}

export async function createSession(
  app: FastifyInstance,
  user: { id: string; tenantId: string; role: Role },
) {
  const token = app.jwt.sign(
    { sub: user.id, tenantId: user.tenantId, role: user.role, type: 'access' },
    { expiresIn: env.ACCESS_TOKEN_TTL },
  )

  const refreshToken = randomBytes(48).toString('base64url')
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000)

  await prisma.refreshToken.create({
    data: {
      tenantId: user.tenantId,
      userId: user.id,
      tokenHash: sha256(refreshToken),
      expiresAt,
    },
  })

  await prisma.refreshToken.deleteMany({
    where: { userId: user.id, expiresAt: { lt: new Date() } },
  })

  return { token, refreshToken, expiresAt: expiresAt.toISOString() }
}

async function enforceLoginAttempts(email: string, ip: string) {
  /* Small in-memory guard on top of the route rate limit. */
  const key = `${ip}:${email}`
  const now = Date.now()
  const entry = attempts.get(key)
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 })
    return
  }
  entry.count += 1
  if (entry.count > 10) {
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'محاولات دخول كثيرة، حاول بعد قليل')
  }
}

async function resolveLoginTenant(email: string, slug?: string) {
  if (slug) {
    return prisma.tenant.findUnique({ where: { slug } })
  }
  /* When no company is specified, find the account by email. This keeps
     login simple for every tenant, not only the default one. */
  const accounts = await prisma.user.findMany({
    where: { email },
    select: { tenantId: true },
    take: 2,
  })
  if (accounts.length > 1) {
    throw badRequest('هذا البريد مسجل في أكثر من شركة. افتح رابط الدخول الخاص بشركتك.')
  }
  if (accounts.length === 0) return null
  return prisma.tenant.findUnique({ where: { id: accounts[0].tenantId } })
}

const attempts = new Map<string, { count: number; resetAt: number }>()

export async function authRoutes(app: FastifyInstance) {
  app.post('/login', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    handler: async request => {
      const body = loginSchema.parse(request.body ?? {})
      const requestedSlug = body.tenant?.trim().toLowerCase() ?? explicitTenantSlug(request)

      await enforceLoginAttempts(body.email, request.ip)

      const tenant = await resolveLoginTenant(body.email, requestedSlug)
      if (!tenant) throw unauthorized('بيانات الدخول غير صحيحة')

      const user = await prisma.user.findUnique({
        where: { tenantId_email: { tenantId: tenant.id, email: body.email } },
      })
      if (!user || user.status !== 'ACTIVE') {
        throw unauthorized('بيانات الدخول غير صحيحة')
      }

      /* The platform owner must still be able to sign in and reactivate a
         suspended company. Regular company accounts are blocked. */
      if (tenant.status !== 'ACTIVE' && user.role !== 'PLATFORM_ADMIN') {
        throw new AppError(403, 'TENANT_SUSPENDED', 'حساب الشركة موقوف')
      }

      const valid = await verifyPassword(body.password, user.passwordHash)
      if (!valid) {
        await audit(request, 'auth.login_failed', 'User', user.id)
        throw unauthorized('بيانات الدخول غير صحيحة')
      }

      attempts.delete(`${request.ip}:${body.email}`)

      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      })

      const session = await createSession(app, user)
      const full = await loadUserContext(user.id)
      await audit(request, 'auth.login', 'User', user.id)

      return { ...session, user: userDto(full) }
    },
  })

  app.post('/refresh', async request => {
    const body = refreshSchema.parse(request.body ?? {})
    const tokenHash = sha256(body.refreshToken)

    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true, tenant: true },
    })

    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throw unauthorized('الجلسة منتهية، يرجى تسجيل الدخول من جديد')
    }
    if (stored.user.status !== 'ACTIVE' || (stored.tenant.status !== 'ACTIVE' && stored.user.role !== 'PLATFORM_ADMIN')) {
      throw unauthorized('الحساب غير مفعّل')
    }

    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    })

    const session = await createSession(app, stored.user)
    const full = await loadUserContext(stored.user.id)
    return { ...session, user: userDto(full) }
  })

  app.post('/logout', async request => {
    const body = refreshSchema.partial().parse(request.body ?? {})
    if (body.refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256(body.refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      })
    }
    return { ok: true }
  })

  app.get('/me', { preHandler: app.authenticate }, async request => {
    const user = await loadUserContext(request.auth.userId)
    return { user: userDto(user) }
  })

  app.post('/change-password', { preHandler: app.authenticate }, async request => {
    const body = changePasswordSchema.parse(request.body ?? {})
    if (body.currentPassword === body.newPassword) {
      throw badRequest('كلمة المرور الجديدة يجب أن تختلف عن الحالية')
    }

    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.auth.userId } })
    const valid = await verifyPassword(body.currentPassword, user.passwordHash)
    if (!valid) throw badRequest('كلمة المرور الحالية غير صحيحة')

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(body.newPassword),
        mustChangePassword: false,
      },
    })
    await prisma.refreshToken.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        /* Keep the caller's own session, revoke every other device. */
        ...(body.refreshToken ? { tokenHash: { not: sha256(body.refreshToken) } } : {}),
      },
      data: { revokedAt: new Date() },
    })
    await audit(request, 'auth.change_password', 'User', user.id)
    return { ok: true }
  })
}

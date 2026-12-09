import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { badRequest, forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'
import { hashPassword } from '../auth/password.js'
import { provisionTenant, TENANT_SLUG_PATTERN } from '../lib/provision-tenant.js'

function requirePlatformAdmin(request: FastifyRequest) {
  if (request.auth.role !== 'PLATFORM_ADMIN') throw forbidden('غير مصرح')
}

const createTenantSchema = z.object({
  name:          z.string().trim().min(2).max(120),
  slug:          z.string().trim().toLowerCase().min(2).max(32).regex(TENANT_SLUG_PATTERN, 'الرابط المختصر غير صالح'),
  adminName:     z.string().trim().min(2).max(120),
  adminEmail:    z.string().trim().toLowerCase().email(),
  adminPassword: z.string().min(8, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل').max(200),
  plan:          z.enum(['starter', 'pro', 'enterprise']).default('starter'),
  departments:   z.array(z.string().trim().min(1)).max(30).optional(),
  positions:     z.array(z.string().trim().min(1)).max(50).optional(),
})

const updateTenantSchema = z.object({
  name:   z.string().trim().min(2).max(120).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  plan:   z.enum(['starter', 'pro', 'enterprise']).optional(),
})

export async function platformRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  // ── GET /platform/tenants ─────────────────────────────────────────
  app.get('/tenants', async request => {
    requirePlatformAdmin(request)

    const tenants = await prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { employees: true, users: { where: { role: { not: 'PLATFORM_ADMIN' } } } } },
      },
    })

    return {
      tenants: tenants.map(t => ({
        id:            t.id,
        slug:          t.slug,
        name:          t.name,
        status:        t.status,
        plan:          t.plan,
        employeeCount: t._count.employees,
        userCount:     t._count.users,
        createdAt:     t.createdAt,
      })),
    }
  })

  // ── POST /platform/tenants ────────────────────────────────────────
  app.post('/tenants', async request => {
    requirePlatformAdmin(request)

    const body = createTenantSchema.parse(request.body ?? {})

    /* Hash outside the transaction: scrypt is slow and would eat into the
       interactive transaction budget on a cold Neon connection. */
    const adminPasswordHash = await hashPassword(body.adminPassword)

    const result = await prisma.$transaction(
      tx => provisionTenant(tx, {
        name: body.name,
        slug: body.slug,
        adminName: body.adminName,
        adminEmail: body.adminEmail,
        adminPasswordHash,
        plan: body.plan,
        departments: body.departments,
        positions: body.positions,
      }),
      { timeout: 30_000 },
    )

    await audit(request, 'platform.tenant_create', 'Tenant', result.tenant.id, {
      slug: result.tenant.slug,
      plan: body.plan,
    })

    return {
      ok: true,
      tenant: { ...result.tenant, plan: body.plan },
      admin: result.admin,
      loginUrl: `/?tenant=${encodeURIComponent(result.tenant.slug)}#/login`,
    }
  })

  // ── PATCH /platform/tenants/:id ───────────────────────────────────
  app.patch('/tenants/:id', async request => {
    requirePlatformAdmin(request)

    const { id } = z.object({ id: z.string().min(1) }).parse(request.params)
    const body = updateTenantSchema.parse(request.body ?? {})

    const existing = await prisma.tenant.findUnique({ where: { id } })
    if (!existing) throw notFound('الشركة غير موجودة')
    if (Object.keys(body).length === 0) throw badRequest('لا يوجد تغيير مطلوب')

    /* Suspending the tenant that hosts the platform account would lock the
       owner out of the platform itself. */
    if (body.status === 'SUSPENDED' && existing.id === request.auth.tenantId) {
      throw badRequest('لا يمكن إيقاف الشركة التي تحتوي حساب المنصة')
    }

    const tenant = await prisma.tenant.update({
      where: { id: existing.id },
      data: body,
    })

    await audit(request, 'platform.tenant_update', 'Tenant', tenant.id, body)

    return {
      ok: true,
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        name: tenant.name,
        status: tenant.status,
        plan: tenant.plan,
      },
    }
  })

  // ── DELETE /platform/tenants/:id ──────────────────────────────────
  app.delete('/tenants/:id', async request => {
    requirePlatformAdmin(request)

    const { id } = z.object({ id: z.string().min(1) }).parse(request.params)
    const { confirm } = z.object({ confirm: z.string().trim().min(1) }).parse(request.query ?? {})

    const existing = await prisma.tenant.findUnique({
      where: { id },
      select: { id: true, slug: true, name: true },
    })
    if (!existing) throw notFound('الشركة غير موجودة')

    /* Deleting the tenant that hosts the platform account would remove the
       owner's own user row. Suspension is the right tool for it instead. */
    if (existing.id === request.auth.tenantId) {
      throw badRequest('لا يمكن حذف الشركة التي تحتوي حساب المنصة')
    }
    if (confirm !== existing.slug) {
      throw badRequest('للتأكيد اكتب الرابط المختصر للشركة كما هو')
    }

    /* Requests reference request types with ON DELETE RESTRICT, so remove
       them first and let the tenant cascade handle everything else. */
    await prisma.$transaction(
      async tx => {
        await tx.request.deleteMany({ where: { tenantId: existing.id } })
        await tx.tenant.delete({ where: { id: existing.id } })
      },
      { timeout: 30_000 },
    )

    await audit(request, 'platform.tenant_delete', 'Tenant', existing.id, {
      slug: existing.slug,
      name: existing.name,
    })

    return { ok: true }
  })

  // ── GET /platform/stats ───────────────────────────────────────────
  app.get('/stats', async request => {
    requirePlatformAdmin(request)

    const [tenantCount, activeCount, suspendedCount, userCount, employeeCount] = await Promise.all([
      prisma.tenant.count(),
      prisma.tenant.count({ where: { status: 'ACTIVE' } }),
      prisma.tenant.count({ where: { status: 'SUSPENDED' } }),
      prisma.user.count({ where: { role: { not: 'PLATFORM_ADMIN' } } }),
      prisma.employee.count(),
    ])

    return { tenantCount, activeCount, suspendedCount, userCount, employeeCount }
  })
}

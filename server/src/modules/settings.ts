import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { forbidden } from '../errors.js'
import { audit } from '../lib/audit.js'
import { env } from '../env.js'

const companySchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email().or(z.literal('')),
  phone: z.string().trim().optional().default(''),
  website: z.string().trim().optional().default(''),
})

const brandingSchema = z.object({
  logoDataUrl: z.string().optional().default(''),
  primaryColor: z.string().trim().default('#7c3aed'),
})

const settingsSchema = z.object({
  company: companySchema.partial().optional(),
  branding: brandingSchema.partial().optional(),
  notifications: z.array(z.boolean()).optional(),
})

const isHr = (role: string) => role === 'ADMIN' || role === 'PLATFORM_ADMIN'

export async function settingsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  app.get('/', async request => {
    const tenant = await prisma.tenant.findUniqueOrThrow({
      where: { id: request.auth.tenantId },
    })
    return {
      company: {
        name: tenant.name,
        email: tenant.companyEmail ?? '',
        phone: tenant.companyPhone ?? '',
        website: tenant.companyWebsite ?? '',
      },
      branding: {
        logoDataUrl: tenant.logoDataUrl ?? '',
        primaryColor: tenant.primaryColor,
      },
      notifications: (tenant.notificationSettings as boolean[] | null) ?? [],
    }
  })

  app.patch('/', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const body = settingsSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const data: Record<string, unknown> = {}
    if (body.company) {
      if (body.company.name !== undefined) data.name = body.company.name
      if (body.company.email !== undefined) data.companyEmail = body.company.email || null
      if (body.company.phone !== undefined) data.companyPhone = body.company.phone
      if (body.company.website !== undefined) data.companyWebsite = body.company.website
    }
    if (body.branding) {
      if (body.branding.logoDataUrl !== undefined) data.logoDataUrl = body.branding.logoDataUrl || null
      if (body.branding.primaryColor !== undefined) data.primaryColor = body.branding.primaryColor
    }
    if (body.notifications !== undefined) data.notificationSettings = body.notifications

    const tenant = await prisma.tenant.update({ where: { id: tenantId }, data })
    await audit(request, 'settings.update', 'Tenant', tenantId)

    return {
      company: {
        name: tenant.name,
        email: tenant.companyEmail ?? '',
        phone: tenant.companyPhone ?? '',
        website: tenant.companyWebsite ?? '',
      },
      branding: {
        logoDataUrl: tenant.logoDataUrl ?? '',
        primaryColor: tenant.primaryColor,
      },
      notifications: (tenant.notificationSettings as boolean[] | null) ?? [],
    }
  })
}

/** Public branding used by the login screen before authentication. */
export async function publicTenantRoutes(app: FastifyInstance) {
  app.get('/tenant', async request => {
    const header = request.headers['x-tenant']
    const slug = String(
      (request.query as { tenant?: string })?.tenant ?? header ?? env.DEFAULT_TENANT_SLUG,
    )
      .trim()
      .toLowerCase()

    const tenant = await prisma.tenant.findUnique({ where: { slug } })
    if (!tenant || tenant.status !== 'ACTIVE') {
      return { tenant: null }
    }

    return {
      tenant: {
        slug: tenant.slug,
        name: tenant.name,
        logoDataUrl: tenant.logoDataUrl ?? '',
        primaryColor: tenant.primaryColor,
      },
    }
  })
}

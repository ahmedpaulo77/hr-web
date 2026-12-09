import type { Prisma } from '../db.js'
import { badRequest } from '../errors.js'
import { requestTypes } from '../data/requestTypes.js'

/* ─────────────────────────────────────────────
   Shared tenant provisioning.

   Used by the platform admin API and by the
   `tenant:create` script so a company created
   either way starts with the same usable setup:
   departments, positions, the request catalogue
   and a reference counter.

   The password is hashed by the caller: scrypt is
   deliberately slow, and doing it inside the
   transaction caused Neon to hit the 5s limit.
   ───────────────────────────────────────────── */

export const DEFAULT_DEPARTMENTS = [
  'الموارد البشرية',
  'المالية',
  'تقنية المعلومات',
  'المبيعات',
  'العمليات',
]

export const DEFAULT_POSITIONS = [
  'مدير',
  'أخصائي',
  'محاسب',
  'مطور برمجيات',
  'مندوب مبيعات',
]

export const TENANT_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/

export interface ProvisionTenantInput {
  name: string
  slug: string
  adminName: string
  adminEmail: string
  /** Output of `hashPassword`; never the plain password. */
  adminPasswordHash: string
  plan?: string
  departments?: string[]
  positions?: string[]
}

export interface ProvisionTenantResult {
  tenant: { id: string; slug: string; name: string }
  admin: { id: string; email: string }
}

const cleanList = (items: string[] | undefined, fallback: string[]) =>
  [...new Set((items?.length ? items : fallback).map(item => item.trim()).filter(Boolean))]

/**
 * Creates a tenant with its first HR admin inside an existing transaction.
 * Throws a 400 `AppError` for duplicate slugs/emails so both callers surface
 * the same Arabic message.
 */
export async function provisionTenant(
  tx: Prisma.TransactionClient,
  input: ProvisionTenantInput,
): Promise<ProvisionTenantResult> {
  const slug = input.slug.trim().toLowerCase()
  const adminEmail = input.adminEmail.trim().toLowerCase()
  const name = input.name.trim()
  const adminName = input.adminName.trim()

  if (!TENANT_SLUG_PATTERN.test(slug)) {
    throw badRequest('الرابط المختصر يجب أن يكون بين 2 و32 حرفاً إنجليزياً صغيراً أو رقماً أو شرطة')
  }
  if (!name || !adminName) throw badRequest('اسم الشركة واسم المسؤول مطلوبان')

  const existingSlug = await tx.tenant.findUnique({ where: { slug }, select: { id: true } })
  if (existingSlug) throw badRequest('هذا الرابط المختصر مستخدم بالفعل')

  /* Emails must stay unique across the platform, otherwise password login
     cannot tell which company the account belongs to. */
  const existingEmail = await tx.user.findFirst({
    where: { email: adminEmail },
    select: { tenant: { select: { slug: true } } },
  })
  if (existingEmail) {
    throw badRequest(`هذا البريد مستخدم بالفعل في شركة "${existingEmail.tenant.slug}"`)
  }

  const tenant = await tx.tenant.create({
    data: {
      slug,
      name,
      plan: input.plan ?? 'starter',
      companyEmail: adminEmail,
      notificationSettings: [true, true, false],
    },
  })

  const departments = cleanList(input.departments, DEFAULT_DEPARTMENTS)
  if (departments.length) {
    await tx.department.createMany({
      data: departments.map(deptName => ({ tenantId: tenant.id, name: deptName })),
    })
  }

  const positions = cleanList(input.positions, DEFAULT_POSITIONS)
  if (positions.length) {
    await tx.position.createMany({
      data: positions.map(positionName => ({ tenantId: tenant.id, name: positionName })),
    })
  }

  if (requestTypes.length) {
    await tx.requestType.createMany({
      data: requestTypes.map((type, index) => ({
        tenantId: tenant.id,
        key: type.id,
        title: type.title,
        description: type.description,
        color: type.color,
        category: type.category,
        fields: type.fields as unknown as object,
        attachments: type.attachments ? (type.attachments as unknown as object) : undefined,
        approvalFlow: type.approvalFlow ?? ['manager'],
        roles: type.roles ?? ['employee', 'manager', 'admin'],
        enabled: true,
        sortOrder: index,
      })),
    })
  }

  await tx.requestCounter.create({
    data: { tenantId: tenant.id, year: new Date().getFullYear(), value: 0 },
  })

  const admin = await tx.user.create({
    data: {
      tenantId: tenant.id,
      email: adminEmail,
      name: adminName,
      passwordHash: input.adminPasswordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  })

  return {
    tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
    admin: { id: admin.id, email: admin.email },
  }
}

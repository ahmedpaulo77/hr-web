import 'dotenv/config'
import { randomBytes } from 'node:crypto'
import { prisma } from '../src/db.js'
import { hashPassword } from '../src/auth/password.js'
import { requestTypes } from '../prisma/data/requestTypes.js'

/* ─────────────────────────────────────────────
   Create a new tenant (company) with its first
   HR admin and a copy of the default request
   catalogue. No demo employees or requests.

   Usage:
     npm run tenant:create -- \
       --name "شركة العميل" \
       --slug client \
       --email hr@client.com \
       --admin-name "اسم المسؤول"

   Optional:
     --password "..."      (otherwise a random one is printed once)
     --departments "الموارد البشرية,المالية"
     --positions "مدير,أخصائي"
   ───────────────────────────────────────────── */

function arg(name: string) {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]?.trim()
  return value && !value.startsWith('--') ? value : undefined
}

const list = (value: string | undefined, fallback: string[]) =>
  [...new Set((value ?? fallback.join(',')).split(',').map(item => item.trim()).filter(Boolean))]

const name = arg('name')
const rawSlug = arg('slug')
const email = arg('email')?.toLowerCase()
const adminName = arg('admin-name')
const providedPassword = arg('password')

if (!name || !rawSlug || !email || !adminName) {
  console.error('Missing arguments.')
  console.error('Usage: npm run tenant:create -- --name "Company" --slug client --email hr@client.com --admin-name "Admin"')
  process.exit(1)
}

const slug = rawSlug.trim().toLowerCase()
if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(slug)) {
  console.error('Slug must be 2-32 characters: lowercase letters, numbers and dashes only.')
  process.exit(1)
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Invalid email address.')
  process.exit(1)
}

const departments = list(arg('departments'), [
  'الموارد البشرية',
  'المالية',
  'تقنية المعلومات',
  'المبيعات',
  'العمليات',
])
const positions = list(arg('positions'), [
  'مدير',
  'أخصائي',
  'محاسب',
  'مطور برمجيات',
  'مندوب مبيعات',
])

async function main() {
  const existingTenant = await prisma.tenant.findUnique({ where: { slug } })
  if (existingTenant) {
    console.error(`Tenant slug "${slug}" is already used by "${existingTenant.name}".`)
    process.exit(1)
  }

  const existingEmail = await prisma.user.findFirst({ where: { email }, select: { tenant: { select: { slug: true } } } })
  if (existingEmail) {
    console.error(`Email "${email}" is already used by tenant "${existingEmail.tenant.slug}". Use a different address.`)
    process.exit(1)
  }

  const password = providedPassword ?? randomBytes(9).toString('base64url')
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.')
    process.exit(1)
  }

  const tenant = await prisma.tenant.create({
    data: {
      slug,
      name,
      companyEmail: email,
      notificationSettings: [true, true, false],
    },
  })

  for (const department of departments) {
    await prisma.department.create({ data: { tenantId: tenant.id, name: department } })
  }
  for (const position of positions) {
    await prisma.position.create({ data: { tenantId: tenant.id, name: position } })
  }

  for (const [index, type] of requestTypes.entries()) {
    await prisma.requestType.create({
      data: {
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
      },
    })
  }

  await prisma.requestCounter.create({
    data: { tenantId: tenant.id, year: new Date().getFullYear(), value: 0 },
  })

  await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email,
      name: adminName,
      passwordHash: await hashPassword(password),
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  })

  console.log('')
  console.log('Tenant created')
  console.log('  · company   :', name)
  console.log('  · slug      :', slug)
  console.log('  · requests  :', requestTypes.length, 'types')
  console.log('  · HR admin  :', email)
  console.log('  · password  :', password)
  console.log('')
  console.log('Login link example: /?tenant=' + slug + '#/login')
  console.log('Change the password after the first login.')
}

main()
  .catch(error => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

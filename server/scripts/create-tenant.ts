import 'dotenv/config'
import { randomBytes } from 'node:crypto'
import { prisma } from '../src/db.js'
import { hashPassword } from '../src/auth/password.js'
import { provisionTenant, TENANT_SLUG_PATTERN } from '../src/lib/provision-tenant.js'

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

const list = (value: string | undefined) =>
  (value ?? '').split(',').map(item => item.trim()).filter(Boolean)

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
if (!TENANT_SLUG_PATTERN.test(slug)) {
  console.error('Slug must be 2-32 characters: lowercase letters, numbers and dashes only.')
  process.exit(1)
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Invalid email address.')
  process.exit(1)
}

const password = providedPassword ?? randomBytes(9).toString('base64url')
if (password.length < 8) {
  console.error('Password must be at least 8 characters.')
  process.exit(1)
}

async function main() {
  const adminPasswordHash = await hashPassword(password)
  const result = await prisma.$transaction(
    tx => provisionTenant(tx, {
      name,
      slug,
      adminName,
      adminEmail: email,
      adminPasswordHash,
      departments: list(arg('departments')),
      positions: list(arg('positions')),
    }),
    { timeout: 30_000 },
  )

  console.log('')
  console.log('Tenant created')
  console.log('  · company   :', result.tenant.name)
  console.log('  · slug      :', result.tenant.slug)
  console.log('  · HR admin  :', result.admin.email)
  console.log('  · password  :', password)
  console.log('')
  console.log('Login link example: /?tenant=' + result.tenant.slug + '#/login')
  console.log('Change the password after the first login.')
}

main()
  .catch(error => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

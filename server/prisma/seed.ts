import 'dotenv/config'
import { prisma } from '../src/db.js'
import { hashPassword } from '../src/auth/password.js'
import { seedEmployees } from './data/employees.js'
import { buildSeedRequests } from './data/seedRequests.js'
import { requestTypes as seedRequestTypes } from '../src/data/requestTypes.js'

/* ─────────────────────────────────────────────
   Demo seed
   Creates one tenant with the demo staff,
   the request catalogue, leave balances,
   attendance and a set of sample requests.

   Run with: npm run db:seed
   It is safe to re-run: the demo tenant is
   dropped and rebuilt from scratch.
   ───────────────────────────────────────────── */

const TENANT_SLUG = (process.env.SEED_TENANT_SLUG ?? 'demo').trim().toLowerCase()
const TENANT_NAME = process.env.SEED_TENANT_NAME ?? 'شركة أفق للتقنية'
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? '123456'
const SEED_DEMO = (process.env.SEED_DEMO ?? 'true') === 'true'

const ROLE_MAP = {
  employee: 'EMPLOYEE',
  manager: 'MANAGER',
  admin: 'ADMIN',
} as const

const STATUS_MAP = {
  active: 'ACTIVE',
  inactive: 'INACTIVE',
} as const

const REQUEST_STATUS_MAP = {
  pending: 'PENDING',
  processing: 'PROCESSING',
  approved: 'APPROVED',
  rejected: 'REJECTED',
  cancelled: 'CANCELLED',
} as const

const isoDate = (date: Date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

const utcDate = (value: string) => new Date(`${value}T00:00:00.000Z`)

function seedIndex(employeeId: string) {
  let hash = 0
  for (let i = 0; i < employeeId.length; i += 1) {
    hash = (hash * 31 + employeeId.charCodeAt(i)) % 97
  }
  return hash
}

function attendanceFor(employeeId: string) {
  const entries: {
    date: Date
    status: 'PRESENT' | 'SHORTAGE' | 'ABSENT' | 'LEAVE' | 'MISSING_PUNCH' | 'SCHEDULED'
    shift: string
    checkIn: string | null
    checkOut: string | null
    shortageMinutes: number
  }[] = []
  const personIndex = seedIndex(employeeId)

  for (let offset = -21; offset < 35; offset += 1) {
    const date = new Date()
    date.setDate(date.getDate() - offset)
    if (date.getDay() === 5 || date.getDay() === 6) continue

    if (offset < 0) {
      entries.push({
        date: utcDate(isoDate(date)),
        status: 'SCHEDULED',
        shift: '08:00 - 16:00',
        checkIn: null,
        checkOut: null,
        shortageMinutes: 0,
      })
      continue
    }

    const marker = (offset + personIndex * 3) % 17
    const status =
      marker === 2 ? 'ABSENT'
        : marker === 5 ? 'MISSING_PUNCH'
          : marker === 8 ? 'SHORTAGE'
            : marker === 11 ? 'LEAVE'
              : 'PRESENT'

    entries.push({
      date: utcDate(isoDate(date)),
      status,
      shift: '08:00 - 16:00',
      checkIn: status === 'ABSENT' || status === 'LEAVE' ? null : status === 'SHORTAGE' ? '08:42' : '07:58',
      checkOut: status === 'MISSING_PUNCH' || status === 'ABSENT' || status === 'LEAVE' ? null : '16:02',
      shortageMinutes: status === 'SHORTAGE' ? 42 : 0,
    })
  }

  return entries
}

async function main() {
  if (!SEED_DEMO) {
    console.error('SEED_DEMO=false: refusing to create demo data.')
    console.error('Use "npm run tenant:create -- ..." to create a real company instead.')
    process.exitCode = 1
    return
  }

  console.log(`Seeding tenant "${TENANT_SLUG}"…`)

  const existing = await prisma.tenant.findUnique({ where: { slug: TENANT_SLUG } })
  if (existing) {
    await prisma.tenant.delete({ where: { id: existing.id } })
    console.log('  · removed previous demo tenant')
  }

  const tenant = await prisma.tenant.create({
    data: {
      slug: TENANT_SLUG,
      name: TENANT_NAME,
      companyEmail: 'hr@example.com',
      companyPhone: '0112345678',
      companyWebsite: 'www.example.com',
      primaryColor: '#7c3aed',
      notificationSettings: [true, true, false],
    },
  })

  /* ── Departments & positions ── */
  const departmentNames = [...new Set(seedEmployees.map(employee => employee.department).filter(Boolean))]
  const positionNames = [...new Set(seedEmployees.map(employee => employee.position).filter(Boolean))]

  const departments = new Map<string, string>()
  for (const name of departmentNames) {
    const department = await prisma.department.create({ data: { tenantId: tenant.id, name } })
    departments.set(name, department.id)
  }

  const positions = new Map<string, string>()
  for (const name of positionNames) {
    const position = await prisma.position.create({ data: { tenantId: tenant.id, name } })
    positions.set(name, position.id)
  }

  /* ── Employees ── */
  const passwordHash = await hashPassword(DEMO_PASSWORD)
  const employeeIdByEmail = new Map<string, string>()
  const employeeIdByLegacyId = new Map<string, string>()

  for (const [index, seed] of seedEmployees.entries()) {
    const employee = await prisma.employee.create({
      data: {
        tenantId: tenant.id,
        employeeNumber: seed.employeeNumber,
        name: seed.name,
        email: seed.email,
        departmentId: departments.get(seed.department) ?? null,
        positionId: positions.get(seed.position) ?? null,
        location: seed.location,
        nationality: seed.nationality,
        hireDate: seed.hireDate ? utcDate(seed.hireDate) : null,
        monthlySalary: seed.monthlySalary ?? null,
        role: ROLE_MAP[seed.role],
        status: STATUS_MAP[seed.status],
        dependents: {
          create: seed.dependents.map(dependent => ({
            tenantId: tenant.id,
            name: dependent.name,
            fatherName: dependent.fatherName ?? null,
            grandfatherName: dependent.grandfatherName ?? null,
            localName: dependent.localName ?? null,
            relation: dependent.relation,
            birthDate: dependent.birthDate ? utcDate(dependent.birthDate) : null,
            gender: dependent.gender,
            idNumber: dependent.idNumber,
            emergencyContactName: dependent.emergencyContactName ?? null,
            emergencyContactPhone: dependent.emergencyContactPhone ?? null,
            email: dependent.email ?? null,
            phone: dependent.phone ?? null,
            address: dependent.address ?? null,
          })),
        },
      },
    })

    employeeIdByEmail.set(seed.email.toLowerCase(), employee.id)
    employeeIdByLegacyId.set(seed.id, employee.id)

    await prisma.user.create({
      data: {
        tenantId: tenant.id,
        employeeId: employee.id,
        email: seed.email.toLowerCase(),
        name: seed.name,
        passwordHash,
        role: ROLE_MAP[seed.role],
        status: 'ACTIVE',
      },
    })

    await prisma.leaveBalance.create({
      data: {
        tenantId: tenant.id,
        employeeId: employee.id,
        entitled: 30,
        used: 8,
        sold: 0,
        donated: 0,
        received: 0,
      },
    })

    if (SEED_DEMO && seed.status === 'active') {
      const rows = attendanceFor(seed.email)
      await prisma.attendanceRecord.createMany({
        data: rows.map(row => ({ ...row, tenantId: tenant.id, employeeId: employee.id })),
        skipDuplicates: true,
      })
    }
  }

  /* Managers reference employees by their demo email. */
  for (const seed of seedEmployees) {
    if (!seed.managerId) continue
    const employeeId = employeeIdByLegacyId.get(seed.id)
    const managerId = employeeIdByEmail.get(seed.managerId.toLowerCase())
    if (!employeeId || !managerId) continue
    await prisma.employee.update({ where: { id: employeeId }, data: { managerId } })
  }

  /* Platform owner (no employee profile). */
  const platformEmail = (process.env.PLATFORM_ADMIN_EMAIL ?? 'owner@hrportal.local').toLowerCase()
  await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email: platformEmail,
      name: 'مالك المنصة',
      passwordHash: await hashPassword(process.env.PLATFORM_ADMIN_PASSWORD ?? 'ChangeMe123!'),
      role: 'PLATFORM_ADMIN',
      status: 'ACTIVE',
    },
  })

  /* ── Request catalogue ── */
  const requestTypeIdByKey = new Map<string, string>()
  for (const [index, type] of seedRequestTypes.entries()) {
    const created = await prisma.requestType.create({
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
    requestTypeIdByKey.set(type.id, created.id)
  }

  /* ── Sample requests ── */
  if (SEED_DEMO) {
    const seededRequests = buildSeedRequests()
    for (const seed of seededRequests) {
      const employeeId = employeeIdByLegacyId.get(seed.employeeId) ?? employeeIdByEmail.get(seed.employeeId.toLowerCase())
      const typeId = requestTypeIdByKey.get(seed.typeId)
      if (!employeeId || !typeId) continue

      const flow = (seed.approvalFlow?.length ? seed.approvalFlow : ['manager']) as string[]
      const finalStage = seed.status === 'approved' ? flow.length : 0
      const submittedAt = new Date(seed.submittedAt)

      await prisma.request.create({
        data: {
          tenantId: tenant.id,
          reference: seed.id,
          typeId,
          status: REQUEST_STATUS_MAP[seed.status],
          employeeId,
          submittedByName: seed.submittedBy.name,
          submittedByRole: seed.submittedBy.role,
          values: seed.values as unknown as object,
          rejectionReason: seed.rejectionReason ?? null,
          approvalFlow: flow,
          approvalStage: finalStage,
          leaveApplied: seed.status === 'approved' && ['leave-annual', 'leave-sale', 'leave-donation'].includes(seed.typeId),
          submittedAt,
          updatedAt: new Date(seed.updatedAt),
          timeline: {
            create: seed.timeline.map(event => ({
              tenantId: tenant.id,
              at: new Date(event.at),
              label: event.label,
              by: event.by,
              role: event.role,
              note: event.note ?? null,
            })),
          },
        },
      })
    }

    await prisma.requestCounter.create({
      data: { tenantId: tenant.id, year: new Date().getFullYear(), value: seededRequests.length },
    })
  } else {
    await prisma.requestCounter.create({
      data: { tenantId: tenant.id, year: new Date().getFullYear(), value: 0 },
    })
  }

  console.log('  · tenant:', tenant.name)
  console.log('  · employees:', seedEmployees.length)
  console.log('  · request types:', seedRequestTypes.length)
  console.log('  · login: employee@hr.com / manager@hr.com / admin@hr.com — password:', DEMO_PASSWORD)
  console.log('  · platform owner:', platformEmail)
  console.log('Seed complete.')
}

main()
  .catch(error => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

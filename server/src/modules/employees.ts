import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { badRequest, forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'
import { toDependentDto, toEmployeeDto } from '../lib/dto.js'
import { hashPassword, generateTemporaryPassword } from '../auth/password.js'

export const employeeInclude = {
  department: true,
  position: true,
  dependents: { orderBy: { createdAt: 'asc' as const } },
}

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD')

const dependentSchema = z.object({
  name: z.string().trim().min(2),
  fatherName: z.string().trim().optional(),
  grandfatherName: z.string().trim().optional(),
  localName: z.string().trim().optional(),
  relation: z.string().trim().min(1),
  birthDate: dateSchema.optional(),
  gender: z.string().trim().min(1),
  idNumber: z.string().trim().min(4),
  emergencyContactName: z.string().trim().optional(),
  emergencyContactPhone: z.string().trim().optional(),
  email: z.string().trim().email().optional().or(z.literal('')),
  phone: z.string().trim().optional(),
  address: z.string().trim().optional(),
})

const employeeSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().toLowerCase().email(),
  employeeNumber: z.string().trim().min(1),
  department: z.string().trim().min(1),
  position: z.string().trim().min(1),
  location: z.string().trim().default(''),
  nationality: z.string().trim().default(''),
  hireDate: dateSchema,
  monthlySalary: z.coerce.number().min(0).optional(),
  managerId: z.string().trim().nullable().optional(),
  role: z.enum(['employee', 'manager', 'admin']).default('employee'),
  status: z.enum(['active', 'inactive']).default('active'),
  password: z.string().min(8).optional(),
  dependents: z.array(dependentSchema).optional(),
})

const employeePatchSchema = employeeSchema.partial().omit({ dependents: true })

const date = (value: string) => new Date(`${value}T00:00:00.000Z`)
const isHr = (request: FastifyRequest) =>
  request.auth.role === 'ADMIN' || request.auth.role === 'PLATFORM_ADMIN'

async function ensureDepartment(tenantId: string, name: string) {
  const existing = await prisma.department.findFirst({ where: { tenantId, name } })
  if (existing) return existing.id
  const created = await prisma.department.create({ data: { tenantId, name } })
  return created.id
}

async function ensurePosition(tenantId: string, name: string) {
  const existing = await prisma.position.findFirst({ where: { tenantId, name } })
  if (existing) return existing.id
  const created = await prisma.position.create({ data: { tenantId, name } })
  return created.id
}

async function findEmployee(request: FastifyRequest, id: string) {
  const employee = await prisma.employee.findFirst({
    where: { id, tenantId: request.auth.tenantId },
    include: employeeInclude,
  })
  if (!employee) throw notFound('الموظف غير موجود')
  return employee
}

export function canAccessEmployee(
  request: FastifyRequest,
  employee: { id: string; managerId?: string | null },
) {
  if (isHr(request)) return true
  if (request.auth.employeeId === employee.id) return true
  return request.auth.role === 'MANAGER' && employee.managerId === request.auth.employeeId
}

export async function employeeRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  app.get('/', async request => {
    const employees = await prisma.employee.findMany({
      where: { tenantId: request.auth.tenantId },
      include: employeeInclude,
      orderBy: { name: 'asc' },
    })
    const hr = isHr(request)
    return {
      employees: employees.map(employee => {
        const dto = toEmployeeDto(employee)
        const seesSalary = hr || employee.id === request.auth.employeeId
        return seesSalary ? dto : { ...dto, monthlySalary: undefined }
      }),
    }
  })

  app.get('/me', async request => {
    if (!request.auth.employeeId) throw notFound('لا يوجد ملف موظف لهذا الحساب')
    const employee = await findEmployee(request, request.auth.employeeId)
    return { employee: toEmployeeDto(employee) }
  })

  app.get('/:id', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const employee = await findEmployee(request, id)
    if (!canAccessEmployee(request, employee) && !isHr(request)) {
      /* Directory names are public to signed-in staff; details are not. */
      throw forbidden()
    }
    const dto = toEmployeeDto(employee)
    return {
      employee:
        isHr(request) || employee.id === request.auth.employeeId
          ? dto
          : { ...dto, monthlySalary: undefined },
    }
  })

  app.post('/', async request => {
    if (!isHr(request)) throw forbidden()
    const body = employeeSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const duplicate = await prisma.employee.findFirst({
      where: { tenantId, OR: [{ email: body.email }, { employeeNumber: body.employeeNumber }] },
    })
    if (duplicate) throw badRequest('البريد الإلكتروني أو الرقم الوظيفي مستخدم بالفعل')

    if (body.managerId) {
      const manager = await prisma.employee.findFirst({
        where: { id: body.managerId, tenantId },
      })
      if (!manager) throw badRequest('المدير المحدد غير موجود')
    }

    const [departmentId, positionId] = await Promise.all([
      ensureDepartment(tenantId, body.department),
      ensurePosition(tenantId, body.position),
    ])

    const password = body.password ?? generateTemporaryPassword()
    const passwordHash = await hashPassword(password)

    const employee = await prisma.employee.create({
      data: {
        tenantId,
        name: body.name,
        email: body.email,
        employeeNumber: body.employeeNumber,
        departmentId,
        positionId,
        location: body.location,
        nationality: body.nationality,
        hireDate: date(body.hireDate),
        monthlySalary: body.monthlySalary ?? null,
        managerId: body.managerId ?? null,
        role: body.role.toUpperCase() as 'EMPLOYEE' | 'MANAGER' | 'ADMIN',
        status: body.status === 'active' ? 'ACTIVE' : 'INACTIVE',
        dependents: body.dependents?.length
          ? {
              create: body.dependents.map(dependent => ({
                tenantId,
                name: dependent.name,
                fatherName: dependent.fatherName ?? null,
                grandfatherName: dependent.grandfatherName ?? null,
                localName: dependent.localName ?? null,
                relation: dependent.relation,
                birthDate: dependent.birthDate ? date(dependent.birthDate) : null,
                gender: dependent.gender,
                idNumber: dependent.idNumber,
                emergencyContactName: dependent.emergencyContactName ?? null,
                emergencyContactPhone: dependent.emergencyContactPhone ?? null,
                email: dependent.email || null,
                phone: dependent.phone ?? null,
                address: dependent.address ?? null,
              })),
            }
          : undefined,
      },
      include: employeeInclude,
    })

    const user = await prisma.user.create({
      data: {
        tenantId,
        employeeId: employee.id,
        email: employee.email,
        name: employee.name,
        passwordHash,
        role: employee.role,
        status: employee.status,
      },
    })

    await prisma.leaveBalance.create({
      data: { tenantId, employeeId: employee.id },
    })

    await audit(request, 'employee.create', 'Employee', employee.id, {
      by: request.auth.userId,
    })

    return {
      employee: toEmployeeDto(employee),
      userId: user.id,
      temporaryPassword: body.password ? undefined : password,
    }
  })

  app.patch('/:id', async request => {
    if (!isHr(request)) throw forbidden()
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const body = employeePatchSchema.parse(request.body ?? {})
    const current = await findEmployee(request, id)
    const tenantId = request.auth.tenantId

    if (body.email && body.email !== current.email) {
      const duplicate = await prisma.employee.findFirst({
        where: { tenantId, email: body.email, id: { not: id } },
      })
      if (duplicate) throw badRequest('البريد الإلكتروني مستخدم بالفعل')
    }
    if (body.employeeNumber && body.employeeNumber !== current.employeeNumber) {
      const duplicate = await prisma.employee.findFirst({
        where: { tenantId, employeeNumber: body.employeeNumber, id: { not: id } },
      })
      if (duplicate) throw badRequest('الرقم الوظيفي مستخدم بالفعل')
    }
    if (body.managerId === id) throw badRequest('لا يمكن أن يكون الموظف مديرًا لنفسه')

    const [departmentId, positionId] = await Promise.all([
      body.department ? ensureDepartment(tenantId, body.department) : undefined,
      body.position ? ensurePosition(tenantId, body.position) : undefined,
    ])

    const employee = await prisma.employee.update({
      where: { id },
      data: {
        name: body.name,
        email: body.email,
        employeeNumber: body.employeeNumber,
        departmentId,
        positionId,
        location: body.location,
        nationality: body.nationality,
        hireDate: body.hireDate ? date(body.hireDate) : undefined,
        monthlySalary: body.monthlySalary,
        managerId: body.managerId === undefined ? undefined : body.managerId,
        role: body.role ? (body.role.toUpperCase() as 'EMPLOYEE' | 'MANAGER' | 'ADMIN') : undefined,
        status: body.status
          ? body.status === 'active'
            ? 'ACTIVE'
            : 'INACTIVE'
          : undefined,
      },
      include: employeeInclude,
    })

    await prisma.user.updateMany({
      where: { employeeId: id, tenantId },
      data: {
        name: body.name,
        email: body.email,
        role: employee.role,
        status: employee.status,
      },
    })

    await audit(request, 'employee.update', 'Employee', id, { by: request.auth.userId })
    return { employee: toEmployeeDto(employee) }
  })

  app.post('/keep-only', async request => {
    if (!isHr(request)) throw forbidden()
    const { emails } = z.object({ emails: z.array(z.string()) }).parse(request.body ?? {})
    const tenantId = request.auth.tenantId
    const keep = new Set(emails.map(email => email.trim().toLowerCase()))
    if (request.auth.email) keep.add(request.auth.email.toLowerCase())

    const doomed = await prisma.employee.findMany({
      where: { tenantId, email: { notIn: [...keep] } },
      select: { id: true },
    })
    const ids = doomed.map(employee => employee.id)
    if (!ids.length) return { ok: true, deleted: 0 }

    await prisma.user.deleteMany({ where: { tenantId, employeeId: { in: ids } } })
    await prisma.employee.deleteMany({ where: { tenantId, id: { in: ids } } })
    await audit(request, 'employee.keep_only', 'Employee', null, { deleted: ids.length })
    return { ok: true, deleted: ids.length }
  })

  app.post('/:id/status', async request => {
    if (!isHr(request)) throw forbidden()
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const current = await findEmployee(request, id)
    if (current.id === request.auth.employeeId) {
      throw badRequest('لا يمكنك تغيير حالة حسابك بنفسك')
    }

    const employee = await prisma.employee.update({
      where: { id },
      data: { status: current.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' },
      include: employeeInclude,
    })
    await prisma.user.updateMany({
      where: { employeeId: id },
      data: { status: employee.status },
    })
    await audit(request, 'employee.toggle_status', 'Employee', id)
    return { employee: toEmployeeDto(employee) }
  })

  app.delete('/:id', async request => {
    if (!isHr(request)) throw forbidden()
    const { id } = z.object({ id: z.string() }).parse(request.params)
    if (id === request.auth.employeeId) throw badRequest('لا يمكنك حذف حسابك بنفسك')

    const employee = await findEmployee(request, id)

    await prisma.user.deleteMany({ where: { employeeId: id, tenantId: request.auth.tenantId } })
    await prisma.employee.delete({ where: { id } })
    await audit(request, 'employee.delete', 'Employee', id, { email: employee.email })
    return { ok: true }
  })

  /* ── Dependents ── */
  app.get('/:id/dependents', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const employee = await findEmployee(request, id)
    if (!canAccessEmployee(request, employee) && !isHr(request)) throw forbidden()
    return { dependents: employee.dependents.map(toDependentDto) }
  })

  app.post('/:id/dependents', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const body = dependentSchema.parse(request.body ?? {})
    const employee = await findEmployee(request, id)
    if (!canAccessEmployee(request, employee) && !isHr(request)) throw forbidden()

    const dependent = await prisma.dependent.create({
      data: {
        tenantId: request.auth.tenantId,
        employeeId: id,
        name: body.name,
        fatherName: body.fatherName ?? null,
        grandfatherName: body.grandfatherName ?? null,
        localName: body.localName ?? null,
        relation: body.relation,
        birthDate: body.birthDate ? date(body.birthDate) : null,
        gender: body.gender,
        idNumber: body.idNumber,
        emergencyContactName: body.emergencyContactName ?? null,
        emergencyContactPhone: body.emergencyContactPhone ?? null,
        email: body.email || null,
        phone: body.phone ?? null,
        address: body.address ?? null,
      },
    })
    await audit(request, 'dependent.create', 'Dependent', dependent.id)
    return { dependent: toDependentDto(dependent) }
  })

  app.delete('/:id/dependents/:dependentId', async request => {
    const params = z
      .object({ id: z.string(), dependentId: z.string() })
      .parse(request.params)
    const employee = await findEmployee(request, params.id)
    if (!canAccessEmployee(request, employee) && !isHr(request)) throw forbidden()

    await prisma.dependent.deleteMany({
      where: {
        id: params.dependentId,
        employeeId: params.id,
        tenantId: request.auth.tenantId,
      },
    })
    await audit(request, 'dependent.delete', 'Dependent', params.dependentId)
    return { ok: true }
  })
}

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { badRequest, forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'

const nameSchema = z.object({
  name: z.string().trim().min(1).max(120),
})

const isHr = (role: string) => role === 'ADMIN' || role === 'PLATFORM_ADMIN'
const param = (value: string) => decodeURIComponent(value)

export async function organizationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  app.get('/', async request => {
    const [departments, positions] = await Promise.all([
      prisma.department.findMany({
        where: { tenantId: request.auth.tenantId },
        orderBy: { name: 'asc' },
      }),
      prisma.position.findMany({
        where: { tenantId: request.auth.tenantId },
        orderBy: { name: 'asc' },
      }),
    ])
    return {
      departments: departments.map(item => item.name),
      positions: positions.map(item => item.name),
    }
  })

  /* ── Departments ── */
  app.post('/departments', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { name } = nameSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const existing = await prisma.department.findFirst({ where: { tenantId, name } })
    if (existing) throw badRequest('القسم موجود بالفعل')

    const department = await prisma.department.create({ data: { tenantId, name } })
    await audit(request, 'department.create', 'Department', department.id, { name })
    return { departments: await departmentNames(tenantId) }
  })

  app.patch('/departments/:name', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const from = param((request.params as { name: string }).name)
    const { name } = nameSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const department = await prisma.department.findFirst({ where: { tenantId, name: from } })
    if (!department) throw notFound('القسم غير موجود')
    if (name !== from) {
      const duplicate = await prisma.department.findFirst({ where: { tenantId, name } })
      if (duplicate) throw badRequest('يوجد قسم بنفس الاسم')
    }

    await prisma.department.update({ where: { id: department.id }, data: { name } })
    await audit(request, 'department.rename', 'Department', department.id, { from, to: name })
    return { departments: await departmentNames(tenantId) }
  })

  app.delete('/departments/:name', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const name = param((request.params as { name: string }).name)
    const tenantId = request.auth.tenantId

    const department = await prisma.department.findFirst({
      where: { tenantId, name },
      include: { _count: { select: { employees: true } } },
    })
    if (!department) throw notFound('القسم غير موجود')
    if (department._count.employees > 0) {
      throw badRequest('لا يمكن حذف قسم مرتبط بموظفين')
    }

    await prisma.department.delete({ where: { id: department.id } })
    await audit(request, 'department.delete', 'Department', department.id, { name })
    return { departments: await departmentNames(tenantId) }
  })

  /* ── Positions ── */
  app.post('/positions', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { name } = nameSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const existing = await prisma.position.findFirst({ where: { tenantId, name } })
    if (existing) throw badRequest('المسمى الوظيفي موجود بالفعل')

    const position = await prisma.position.create({ data: { tenantId, name } })
    await audit(request, 'position.create', 'Position', position.id, { name })
    return { positions: await positionNames(tenantId) }
  })

  app.patch('/positions/:name', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const from = param((request.params as { name: string }).name)
    const { name } = nameSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const position = await prisma.position.findFirst({ where: { tenantId, name: from } })
    if (!position) throw notFound('المسمى الوظيفي غير موجود')
    if (name !== from) {
      const duplicate = await prisma.position.findFirst({ where: { tenantId, name } })
      if (duplicate) throw badRequest('يوجد مسمى وظيفي بنفس الاسم')
    }

    await prisma.position.update({ where: { id: position.id }, data: { name } })
    await audit(request, 'position.rename', 'Position', position.id, { from, to: name })
    return { positions: await positionNames(tenantId) }
  })

  app.delete('/positions/:name', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const name = param((request.params as { name: string }).name)
    const tenantId = request.auth.tenantId

    const position = await prisma.position.findFirst({
      where: { tenantId, name },
      include: { _count: { select: { employees: true } } },
    })
    if (!position) throw notFound('المسمى الوظيفي غير موجود')
    if (position._count.employees > 0) {
      throw badRequest('لا يمكن حذف مسمى وظيفي مرتبط بموظفين')
    }

    await prisma.position.delete({ where: { id: position.id } })
    await audit(request, 'position.delete', 'Position', position.id, { name })
    return { positions: await positionNames(tenantId) }
  })
}

async function departmentNames(tenantId: string) {
  const rows = await prisma.department.findMany({ where: { tenantId }, orderBy: { name: 'asc' } })
  return rows.map(row => row.name)
}

async function positionNames(tenantId: string) {
  const rows = await prisma.position.findMany({ where: { tenantId }, orderBy: { name: 'asc' } })
  return rows.map(row => row.name)
}

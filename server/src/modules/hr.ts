import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'
import { toAttendanceDto, toDocumentDto, toLeaveBalanceDto } from '../lib/dto.js'

const isHr = (role: string) => role === 'ADMIN' || role === 'PLATFORM_ADMIN'

const balanceSchema = z.object({
  entitled: z.number().min(0).optional(),
  used: z.number().min(0).optional(),
  sold: z.number().min(0).optional(),
  donated: z.number().min(0).optional(),
  received: z.number().min(0).optional(),
})

export async function hrRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  /* ── Leave balances ── */
  app.get('/balances', async request => {
    const where: Record<string, unknown> = { tenantId: request.auth.tenantId }

    if (!isHr(request.auth.role)) {
      if (request.auth.role === 'MANAGER' && request.auth.employeeId) {
        where.employee = {
          OR: [
            { id: request.auth.employeeId },
            { managerId: request.auth.employeeId },
          ],
        }
      } else {
        where.employeeId = request.auth.employeeId ?? '__none__'
      }
    }

    const rows = await prisma.leaveBalance.findMany({ where })
    return {
      balances: Object.fromEntries(
        rows.map(row => {
          const dto = toLeaveBalanceDto(row)
          return [
            row.employeeId,
            {
              entitled: dto.entitled,
              used: dto.used,
              sold: dto.sold,
              donated: dto.donated,
              received: dto.received,
            },
          ]
        }),
      ),
    }
  })

  app.put('/balances/:employeeId', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { employeeId } = z.object({ employeeId: z.string() }).parse(request.params)
    const body = balanceSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const employee = await prisma.employee.findFirst({ where: { id: employeeId, tenantId } })
    if (!employee) throw notFound('الموظف غير موجود')

    const balance = await prisma.leaveBalance.upsert({
      where: { employeeId },
      create: { tenantId, employeeId, ...body },
      update: body,
    })

    await audit(request, 'leave_balance.update', 'LeaveBalance', balance.id, {
      employeeId,
      ...body,
    })
    return { balance: toLeaveBalanceDto(balance) }
  })

  /* ── Attendance ── */
  app.get('/attendance', async (request: FastifyRequest) => {
    const query = z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
        employeeId: z.string().optional(),
      })
      .parse(request.query ?? {})

    const where: Record<string, unknown> = { tenantId: request.auth.tenantId }

    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
        ...(query.to ? { lte: new Date(`${query.to}T00:00:00.000Z`) } : {}),
      }
    }

    if (query.employeeId) {
      if (!isHr(request.auth.role) && query.employeeId !== request.auth.employeeId) {
        throw forbidden()
      }
      where.employeeId = query.employeeId
    } else if (!isHr(request.auth.role)) {
      if (request.auth.role === 'MANAGER' && request.auth.employeeId) {
        where.employee = {
          OR: [
            { id: request.auth.employeeId },
            { managerId: request.auth.employeeId },
          ],
        }
      } else {
        where.employeeId = request.auth.employeeId ?? '__none__'
      }
    }

    const rows = await prisma.attendanceRecord.findMany({
      where,
      orderBy: { date: 'asc' },
      take: 2000,
    })
    return { attendance: rows.map(toAttendanceDto) }
  })

  /* ── Documents ── */
  app.get('/documents', async request => {
    const query = z.object({ employeeId: z.string().optional() }).parse(request.query ?? {})
    const where: Record<string, unknown> = { tenantId: request.auth.tenantId }

    if (query.employeeId) {
      if (!isHr(request.auth.role) && query.employeeId !== request.auth.employeeId) {
        throw forbidden()
      }
      where.employeeId = query.employeeId
    } else if (!isHr(request.auth.role)) {
      where.employeeId = request.auth.employeeId ?? '__none__'
    }

    const rows = await prisma.employeeDocument.findMany({
      where,
      orderBy: { uploadedAt: 'desc' },
    })

    const grouped: Record<string, ReturnType<typeof toDocumentDto>[]> = {}
    for (const row of rows) {
      const dto = toDocumentDto(row)
      grouped[row.employeeId] = [...(grouped[row.employeeId] ?? []), dto]
    }
    return { documents: grouped }
  })

  app.delete('/documents/:id', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const document = await prisma.employeeDocument.findFirst({
      where: { id, tenantId: request.auth.tenantId },
    })
    if (!document) throw notFound('المستند غير موجود')

    if (!isHr(request.auth.role) && document.employeeId !== request.auth.employeeId) {
      throw forbidden()
    }

    await prisma.employeeDocument.delete({ where: { id: document.id } })
    await audit(request, 'document.delete', 'EmployeeDocument', document.id)

    return { ok: true, storageKey: document.storageKey }
  })

  /* ── Aggregate stats for the dashboard ── */
  app.get('/stats', async request => {
    const tenantId = request.auth.tenantId
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

    const [employees, activeEmployees, pending, processing, approvedThisMonth, rejected, departments] =
      await Promise.all([
        prisma.employee.count({ where: { tenantId } }),
        prisma.employee.count({ where: { tenantId, status: 'ACTIVE' } }),
        prisma.request.count({ where: { tenantId, status: 'PENDING' } }),
        prisma.request.count({ where: { tenantId, status: 'PROCESSING' } }),
        prisma.request.count({
          where: { tenantId, status: 'APPROVED', updatedAt: { gte: monthStart } },
        }),
        prisma.request.count({ where: { tenantId, status: 'REJECTED' } }),
        prisma.department.count({ where: { tenantId } }),
      ])

    return {
      stats: {
        employees,
        activeEmployees,
        departments,
        requests: { pending, processing, approvedThisMonth, rejected },
      },
    }
  })

  /* ── Clear demo operational data (used before handing a tenant over) ── */
  app.post('/clear-demo', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const tenantId = request.auth.tenantId

    await prisma.$transaction([
      prisma.attendanceRecord.deleteMany({ where: { tenantId } }),
      prisma.employeeDocument.deleteMany({ where: { tenantId } }),
      prisma.leaveBalance.updateMany({
        where: { tenantId },
        data: { entitled: 30, used: 8, sold: 0, donated: 0, received: 0 },
      }),
      prisma.notification.deleteMany({ where: { tenantId } }),
    ])

    await audit(request, 'demo.clear_operations', 'Tenant', tenantId)
    return { ok: true }
  })

  /* ── Notifications ── */
  app.get('/notifications', async request => {
    const rows = await prisma.notification.findMany({
      where: { tenantId: request.auth.tenantId, userId: request.auth.userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    return {
      notifications: rows.map(row => ({
        id: row.id,
        title: row.title,
        body: row.body,
        read: row.read,
        createdAt: row.createdAt.toISOString(),
      })),
      unread: rows.filter(row => !row.read).length,
    }
  })

  app.post('/notifications/read-all', async request => {
    await prisma.notification.updateMany({
      where: { tenantId: request.auth.tenantId, userId: request.auth.userId, read: false },
      data: { read: true },
    })
    return { ok: true }
  })

  app.post('/notifications/:id/read', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    await prisma.notification.updateMany({
      where: { id, tenantId: request.auth.tenantId, userId: request.auth.userId },
      data: { read: true },
    })
    return { ok: true }
  })
}

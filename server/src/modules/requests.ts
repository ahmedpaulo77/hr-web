import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { badRequest, forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'
import { toRequestDto } from '../lib/dto.js'
import { ROLE_LABEL } from '../auth/types.js'

const requestInclude = {
  type: { select: { key: true, title: true, fields: true } },
  employee: { include: { department: true } },
  timeline: { orderBy: { at: 'asc' as const } },
  attachments: true,
}

const valueSchema = z.union([z.string(), z.boolean(), z.number()])

const createSchema = z.object({
  typeId: z.string().trim().min(1),
  employeeId: z.string().trim().optional(),
  values: z.record(z.string(), valueSchema).default({}),
  attachmentIds: z.array(z.string()).optional(),
  approvalFlow: z.array(z.enum(['manager', 'admin'])).optional(),
})

const updateSchema = z.object({
  values: z.record(z.string(), valueSchema),
  attachmentIds: z.array(z.string()).optional(),
})

const rejectSchema = z.object({
  reason: z.string().trim().min(3, 'يرجى إدخال سبب الرفض').max(2000),
})

const statusSchema = z.object({
  status: z.enum(['pending', 'processing', 'approved', 'rejected', 'cancelled']),
  note: z.string().trim().max(2000).optional(),
})

const isHr = (role: string) => role === 'ADMIN' || role === 'PLATFORM_ADMIN'
const lowerRole = (role: string) => role.toLowerCase()

const LEAVE_TYPES = ['leave-annual', 'leave-sale', 'leave-donation']

type ApprovalRole = 'manager' | 'admin'

interface FlowRequest {
  status: string
  approvalFlow: string[]
  approvalStage: number
  employee: { managerId?: string | null }
}

function flowOf(request: { approvalFlow: string[] }) {
  return (request.approvalFlow.length ? request.approvalFlow : ['manager']) as ApprovalRole[]
}

function canApprove(request: FlowRequest, auth: { role: string; employeeId: string | null }) {
  if (!['PENDING', 'PROCESSING'].includes(request.status)) return false
  const role = flowOf(request)[request.approvalStage]
  if (!role) return false
  if (role === 'admin') return isHr(auth.role)
  return (
    (auth.role === 'MANAGER' || isHr(auth.role)) &&
    (isHr(auth.role) || request.employee.managerId === auth.employeeId)
  )
}

function validateValues(type: { fields: unknown }, values: Record<string, unknown>) {
  const fields = (type.fields as { id: string; label: string; required: boolean; type: string }[]) ?? []
  for (const field of fields) {
    if (!field.required) continue
    const value = values[field.id]
    if (field.type === 'checkbox') {
      if (value !== true) throw badRequest(`الحقل "${field.label}" مطلوب`)
      continue
    }
    if (value === undefined || value === null || String(value).trim() === '') {
      throw badRequest(`الحقل "${field.label}" مطلوب`)
    }
  }
}

function normalizeValues(values: Record<string, string | boolean | number>) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, typeof value === 'number' ? String(value) : value]),
  )
}

async function nextReference(tenantId: string) {
  const year = new Date().getFullYear()
  const counter = await prisma.requestCounter.upsert({
    where: { tenantId_year: { tenantId, year } },
    create: { tenantId, year, value: 1 },
    update: { value: { increment: 1 } },
  })
  return `REQ-${year}-${String(counter.value).padStart(4, '0')}`
}

async function notifyUsers(tenantId: string, userIds: string[], title: string, body: string) {
  const unique = [...new Set(userIds)].filter(Boolean)
  if (!unique.length) return
  try {
    await prisma.notification.createMany({
      data: unique.map(userId => ({ tenantId, userId, title, body })),
    })
  } catch {
    /* notifications are best-effort */
  }
}

async function notifyApprovers(
  tenantId: string,
  flow: ApprovalRole[],
  stage: number,
  employee: { id: string; managerId?: string | null },
  title: string,
  body: string,
) {
  const role = flow[stage]
  if (!role) return

  if (role === 'admin') {
    const hr = await prisma.user.findMany({
      where: { tenantId, role: { in: ['ADMIN', 'PLATFORM_ADMIN'] }, status: 'ACTIVE' },
      select: { id: true },
    })
    await notifyUsers(tenantId, hr.map(user => user.id), title, body)
    return
  }

  if (employee.managerId) {
    const manager = await prisma.user.findFirst({
      where: { tenantId, employeeId: employee.managerId, status: 'ACTIVE' },
      select: { id: true },
    })
    if (manager) await notifyUsers(tenantId, [manager.id], title, body)
  }
  const hr = await prisma.user.findMany({
    where: { tenantId, role: { in: ['ADMIN', 'PLATFORM_ADMIN'] }, status: 'ACTIVE' },
    select: { id: true },
  })
  await notifyUsers(tenantId, hr.map(user => user.id), title, body)
}

async function applyApprovedLeave(tenantId: string, request: {
  id: string
  type: { key: string }
  employeeId: string
  values: unknown
  leaveApplied: boolean
}) {
  if (request.leaveApplied) return
  if (!LEAVE_TYPES.includes(request.type.key)) return

  const values = (request.values ?? {}) as Record<string, unknown>
  const days = Math.max(0, Number(values.days_count) || 0)
  if (!days) return

  const employee = await prisma.employee.findFirst({
    where: { id: request.employeeId, tenantId },
  })
  if (!employee) return

  const balance = await prisma.leaveBalance.upsert({
    where: { employeeId: request.employeeId },
    create: { tenantId, employeeId: request.employeeId },
    update: {},
  })

  if (request.type.key === 'leave-annual') {
    await prisma.leaveBalance.update({
      where: { id: balance.id },
      data: { used: { increment: days } },
    })
  } else if (request.type.key === 'leave-sale') {
    await prisma.leaveBalance.update({
      where: { id: balance.id },
      data: { sold: { increment: days } },
    })
  } else if (request.type.key === 'leave-donation') {
    const rawRecipient = String(values.recipient_id ?? '').trim().toLowerCase()
    const recipient = rawRecipient
      ? await prisma.employee.findFirst({
          where: {
            tenantId,
            OR: [{ id: rawRecipient }, { email: rawRecipient }],
          },
        })
      : null

    if (!recipient || recipient.id === request.employeeId) return

    await prisma.$transaction([
      prisma.leaveBalance.update({
        where: { id: balance.id },
        data: { donated: { increment: days } },
      }),
      prisma.leaveBalance.upsert({
        where: { employeeId: recipient.id },
        create: { tenantId, employeeId: recipient.id, received: days, used: 0, entitled: 30 },
        update: { received: { increment: days } },
      }),
    ])
  }

  await prisma.request.update({
    where: { id: request.id },
    data: { leaveApplied: true },
  })
}

async function findRequest(tenantId: string, reference: string) {
  const request = await prisma.request.findUnique({
    where: { tenantId_reference: { tenantId, reference } },
    include: requestInclude,
  })
  if (!request) throw notFound('الطلب غير موجود')
  return request
}

function assertVisible(
  request: FastifyRequest,
  row: { employeeId: string; employee: { managerId?: string | null } },
) {
  if (isHr(request.auth.role)) return
  if (row.employeeId === request.auth.employeeId) return
  if (request.auth.role === 'MANAGER' && row.employee.managerId === request.auth.employeeId) return
  throw forbidden('لا يمكنك الوصول إلى هذا الطلب')
}

export async function requestRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  app.get('/', async request => {
    const query = z
      .object({
        status: z.enum(['pending', 'processing', 'approved', 'rejected', 'cancelled']).optional(),
        employeeId: z.string().optional(),
        limit: z.coerce.number().int().positive().max(500).optional(),
      })
      .parse(request.query ?? {})

    const where: Record<string, unknown> = { tenantId: request.auth.tenantId }
    if (query.status) where.status = query.status.toUpperCase()

    if (query.employeeId) {
      if (!isHr(request.auth.role) && query.employeeId !== request.auth.employeeId) {
        throw forbidden()
      }
      where.employeeId = query.employeeId
    } else if (!isHr(request.auth.role)) {
      if (request.auth.role === 'MANAGER' && request.auth.employeeId) {
        where.OR = [
          { employeeId: request.auth.employeeId },
          { employee: { managerId: request.auth.employeeId } },
        ]
      } else {
        where.employeeId = request.auth.employeeId ?? '__none__'
      }
    }

    const rows = await prisma.request.findMany({
      where,
      include: requestInclude,
      orderBy: { submittedAt: 'desc' },
      take: query.limit ?? 300,
    })

    return { requests: rows.map(toRequestDto) }
  })

  app.get('/pending-approvals', async request => {
    const rows = await prisma.request.findMany({
      where: {
        tenantId: request.auth.tenantId,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
      include: requestInclude,
      orderBy: { submittedAt: 'asc' },
    })
    return {
      requests: rows
        .filter(row =>
          canApprove(
            {
              status: row.status,
              approvalFlow: row.approvalFlow,
              approvalStage: row.approvalStage,
              employee: row.employee,
            },
            request.auth,
          ),
        )
        .map(toRequestDto),
    }
  })

  app.delete('/', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const result = await prisma.request.deleteMany({
      where: { tenantId: request.auth.tenantId },
    })
    await audit(request, 'request.delete_all', 'Request', null, { deleted: result.count })
    return { ok: true, deleted: result.count }
  })

  app.get('/:id', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const row = await findRequest(request.auth.tenantId, id)
    assertVisible(request, row)
    return { request: toRequestDto(row) }
  })

  app.post('/', async request => {
    const body = createSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const employeeId =
      body.employeeId && isHr(request.auth.role) ? body.employeeId : request.auth.employeeId
    if (!employeeId) throw badRequest('لا يوجد ملف موظف مرتبط بهذا الحساب')

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId, status: 'ACTIVE' },
    })
    if (!employee) throw notFound('الموظف غير موجود')

    const type = await prisma.requestType.findUnique({
      where: { tenantId_key: { tenantId, key: body.typeId } },
    })
    if (!type || !type.enabled) throw notFound('نوع الطلب غير متاح')

    const role = lowerRole(request.auth.role) === 'platform_admin'
      ? 'admin'
      : lowerRole(request.auth.role)
    if (!type.roles.includes(role)) throw forbidden('هذا النوع غير متاح لدورك')

    const values = normalizeValues(body.values)
    validateValues(type, values)

    const flow = (body.approvalFlow ?? (type.approvalFlow as ApprovalRole[])) ?? ['manager']
    if (!flow.length) throw badRequest('مسار الموافقة غير صالح')

    const reference = await nextReference(tenantId)
    const now = new Date()

    const created = await prisma.request.create({
      data: {
        tenantId,
        reference,
        typeId: type.id,
        status: 'PENDING',
        employeeId: employee.id,
        submittedById: request.auth.userId,
        submittedByName: request.auth.name,
        submittedByRole: ROLE_LABEL[request.auth.role],
        values: values as unknown as object,
        approvalFlow: flow,
        approvalStage: 0,
        submittedAt: now,
        updatedAt: now,
        timeline: {
          create: {
            tenantId,
            at: now,
            label: 'تم تقديم الطلب',
            by: request.auth.name,
            role: ROLE_LABEL[request.auth.role],
          },
        },
      },
      include: requestInclude,
    })

    if (body.attachmentIds?.length) {
      await prisma.attachment.updateMany({
        where: {
          id: { in: body.attachmentIds },
          tenantId,
          requestId: null,
        },
        data: { requestId: created.id },
      })
    }

    await notifyApprovers(
      tenantId,
      flow,
      0,
      employee,
      'طلب جديد بانتظار الاعتماد',
      `${request.auth.name} قدّم طلب "${type.title}" رقم ${reference}`,
    )
    await audit(request, 'request.create', 'Request', created.id, { reference })

    const fresh = await findRequest(tenantId, reference)
    return { request: toRequestDto(fresh) }
  })

  app.patch('/:id', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const body = updateSchema.parse(request.body ?? {})
    const row = await findRequest(request.auth.tenantId, id)

    if (row.employeeId !== request.auth.employeeId && !isHr(request.auth.role)) {
      throw forbidden()
    }
    if (row.status !== 'PENDING') {
      throw badRequest('لا يمكن تعديل طلب بدأ اعتماده')
    }

    const values = normalizeValues(body.values)
    validateValues(row.type, values)

    await prisma.request.update({
      where: { id: row.id },
      data: {
        values: values as unknown as object,
        timeline: {
          create: {
            tenantId: request.auth.tenantId,
            label: 'تم تعديل بيانات الطلب',
            by: request.auth.name,
            role: ROLE_LABEL[request.auth.role],
          },
        },
      },
    })

    if (body.attachmentIds?.length) {
      await prisma.attachment.updateMany({
        where: {
          id: { in: body.attachmentIds },
          tenantId: request.auth.tenantId,
          requestId: null,
        },
        data: { requestId: row.id },
      })
    }

    await audit(request, 'request.update', 'Request', row.id, { reference: row.reference })
    const fresh = await findRequest(request.auth.tenantId, id)
    return { request: toRequestDto(fresh) }
  })

  app.post('/:id/approve', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const row = await findRequest(request.auth.tenantId, id)

    if (!canApprove(row, request.auth)) {
      throw forbidden('ليست لديك صلاحية اعتماد هذا الطلب في مرحلته الحالية')
    }

    const flow = flowOf(row)
    const nextStage = row.approvalStage + 1
    const finalStage = nextStage >= flow.length
    const nextRole = flow[nextStage]
    const nextStatus = finalStage ? 'APPROVED' : nextRole === 'admin' ? 'PROCESSING' : 'PENDING'
    const label = finalStage
      ? 'تمت الموافقة النهائية على الطلب'
      : `تم اعتماد المرحلة والانتقال إلى ${nextRole === 'admin' ? 'الموارد البشرية' : 'المدير المباشر'}`

    await prisma.request.update({
      where: { id: row.id },
      data: {
        status: nextStatus,
        approvalStage: nextStage,
        timeline: {
          create: {
            tenantId: request.auth.tenantId,
            label,
            by: request.auth.name,
            role: ROLE_LABEL[request.auth.role],
          },
        },
      },
    })

    if (finalStage) {
      await applyApprovedLeave(request.auth.tenantId, row)
    } else {
      await notifyApprovers(
        request.auth.tenantId,
        flow,
        nextStage,
        row.employee,
        'طلب بانتظار اعتمادك',
        `الطلب ${row.reference} انتقل إلى مرحلتك`,
      )
    }

    await audit(request, 'request.approve', 'Request', row.id, {
      reference: row.reference,
      finalStage,
    })
    const fresh = await findRequest(request.auth.tenantId, id)
    return { request: toRequestDto(fresh) }
  })

  app.post('/:id/reject', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const body = rejectSchema.parse(request.body ?? {})
    const row = await findRequest(request.auth.tenantId, id)

    if (!canApprove(row, request.auth)) {
      throw forbidden('ليست لديك صلاحية رفض هذا الطلب')
    }

    await prisma.request.update({
      where: { id: row.id },
      data: {
        status: 'REJECTED',
        rejectionReason: body.reason,
        timeline: {
          create: {
            tenantId: request.auth.tenantId,
            label: 'تم رفض الطلب',
            by: request.auth.name,
            role: ROLE_LABEL[request.auth.role],
            note: body.reason,
          },
        },
      },
    })

    const employeeUser = await prisma.user.findFirst({
      where: { tenantId: request.auth.tenantId, employeeId: row.employeeId },
      select: { id: true },
    })
    if (employeeUser) {
      await notifyUsers(
        request.auth.tenantId,
        [employeeUser.id],
        'تم رفض طلبك',
        `الطلب ${row.reference}: ${body.reason}`,
      )
    }

    await audit(request, 'request.reject', 'Request', row.id, { reference: row.reference })
    const fresh = await findRequest(request.auth.tenantId, id)
    return { request: toRequestDto(fresh) }
  })

  app.post('/:id/cancel', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const row = await findRequest(request.auth.tenantId, id)

    if (row.employeeId !== request.auth.employeeId && !isHr(request.auth.role)) {
      throw forbidden()
    }
    if (['APPROVED', 'CANCELLED'].includes(row.status)) {
      throw badRequest('لا يمكن إلغاء هذا الطلب في حالته الحالية')
    }

    await prisma.request.update({
      where: { id: row.id },
      data: {
        status: 'CANCELLED',
        timeline: {
          create: {
            tenantId: request.auth.tenantId,
            label: 'تم إلغاء الطلب',
            by: request.auth.name,
            role: ROLE_LABEL[request.auth.role],
            note: 'أُلغي بواسطة الموظف',
          },
        },
      },
    })
    await audit(request, 'request.cancel', 'Request', row.id, { reference: row.reference })
    const fresh = await findRequest(request.auth.tenantId, id)
    return { request: toRequestDto(fresh) }
  })

  app.post('/:id/status', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const body = statusSchema.parse(request.body ?? {})
    const row = await findRequest(request.auth.tenantId, id)

    const labels: Record<string, string> = {
      pending: 'تم إعادة الطلب إلى قائمة الانتظار',
      processing: 'الطلب قيد المعالجة',
      approved: 'تمت الموافقة على الطلب',
      rejected: 'تم رفض الطلب',
      cancelled: 'تم إلغاء الطلب',
    }

    await prisma.request.update({
      where: { id: row.id },
      data: {
        status: body.status.toUpperCase() as
          | 'PENDING'
          | 'PROCESSING'
          | 'APPROVED'
          | 'REJECTED'
          | 'CANCELLED',
        rejectionReason: body.status === 'rejected' ? body.note ?? null : row.rejectionReason,
        timeline: {
          create: {
            tenantId: request.auth.tenantId,
            label: labels[body.status],
            by: request.auth.name,
            role: ROLE_LABEL[request.auth.role],
            note: body.note ?? null,
          },
        },
      },
    })

    if (body.status === 'approved') {
      await applyApprovedLeave(request.auth.tenantId, row)
    }

    await audit(request, 'request.set_status', 'Request', row.id, {
      reference: row.reference,
      status: body.status,
    })
    const fresh = await findRequest(request.auth.tenantId, id)
    return { request: toRequestDto(fresh) }
  })
}

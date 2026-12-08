import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { badRequest, forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'
import { toRequestTypeDto } from '../lib/dto.js'

export const fieldSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1),
  type: z.enum([
    'text',
    'date',
    'select',
    'number',
    'file',
    'textarea',
    'checkbox',
    'iban',
    'dependent',
  ]),
  required: z.boolean().default(false),
  options: z.array(z.string()).optional(),
  placeholder: z.string().optional(),
  help: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  maxLength: z.number().optional(),
  readOnly: z.boolean().optional(),
  hidden: z.boolean().optional(),
})

const typeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1),
  description: z.string().trim().default(''),
  color: z.string().trim().default('#7c3aed'),
  category: z.enum(['salary', 'leave', 'documents', 'hr', 'allowances']),
  fields: z.array(fieldSchema).default([]),
  attachments: z
    .object({ required: z.boolean(), hint: z.string() })
    .optional(),
  approvalFlow: z.array(z.enum(['manager', 'admin'])).optional(),
  roles: z.array(z.enum(['employee', 'manager', 'admin'])).optional(),
})

const typePatchSchema = typeSchema.partial().omit({ id: true })
const fieldPatchSchema = fieldSchema.partial().omit({ id: true })

const isHr = (role: string) => role === 'ADMIN' || role === 'PLATFORM_ADMIN'
const lowerRole = (role: string) => role.toLowerCase()

async function findType(tenantId: string, key: string) {
  const type = await prisma.requestType.findUnique({
    where: { tenantId_key: { tenantId, key } },
  })
  if (!type) throw notFound('نوع الطلب غير موجود')
  return type
}

function nextSortOrder(rows: { sortOrder: number }[]) {
  return rows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1
}

export async function requestTypeRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  app.get('/', async request => {
    const query = z
      .object({ available: z.enum(['true', 'false']).optional() })
      .parse(request.query ?? {})

    const types = await prisma.requestType.findMany({
      where: { tenantId: request.auth.tenantId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    })

    const role = lowerRole(request.auth.role) === 'platform_admin'
      ? 'admin'
      : lowerRole(request.auth.role)

    const visible = query.available === 'true'
      ? types.filter(type => type.enabled && type.roles.includes(role))
      : types

    return { types: visible.map(toRequestTypeDto) }
  })

  app.post('/', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const body = typeSchema.parse(request.body ?? {})
    const tenantId = request.auth.tenantId

    const existing = await prisma.requestType.findUnique({
      where: { tenantId_key: { tenantId, key: body.id } },
    })
    if (existing) throw badRequest('يوجد نوع طلب بنفس المعرّف')

    const rows = await prisma.requestType.findMany({
      where: { tenantId },
      select: { sortOrder: true },
    })

    const type = await prisma.requestType.create({
      data: {
        tenantId,
        key: body.id,
        title: body.title,
        description: body.description,
        color: body.color,
        category: body.category,
        fields: body.fields as unknown as object,
        attachments: body.attachments as unknown as object | undefined,
        approvalFlow: body.approvalFlow ?? ['manager'],
        roles: body.roles ?? ['employee', 'manager', 'admin'],
        sortOrder: nextSortOrder(rows),
      },
    })
    await audit(request, 'request_type.create', 'RequestType', type.id, { key: type.key })
    return { type: toRequestTypeDto(type) }
  })

  app.patch('/:key', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { key } = z.object({ key: z.string() }).parse(request.params)
    const body = typePatchSchema.parse(request.body ?? {})
    const current = await findType(request.auth.tenantId, key)

    const type = await prisma.requestType.update({
      where: { id: current.id },
      data: {
        title: body.title,
        description: body.description,
        color: body.color,
        category: body.category,
        fields: body.fields ? (body.fields as unknown as object) : undefined,
        attachments:
          body.attachments === undefined
            ? undefined
            : (body.attachments as unknown as object),
        approvalFlow: body.approvalFlow,
        roles: body.roles,
      },
    })
    await audit(request, 'request_type.update', 'RequestType', type.id, { key })
    return { type: toRequestTypeDto(type) }
  })

  app.post('/:key/toggle', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { key } = z.object({ key: z.string() }).parse(request.params)
    const current = await findType(request.auth.tenantId, key)

    const type = await prisma.requestType.update({
      where: { id: current.id },
      data: { enabled: !current.enabled },
    })
    await audit(request, 'request_type.toggle', 'RequestType', type.id, {
      enabled: type.enabled,
    })
    return { type: toRequestTypeDto(type) }
  })

  app.delete('/:key', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { key } = z.object({ key: z.string() }).parse(request.params)
    const current = await findType(request.auth.tenantId, key)

    const used = await prisma.request.count({ where: { typeId: current.id } })
    if (used > 0) {
      throw badRequest('هذا النوع مستخدم في طلبات سابقة، يمكنك تعطيله بدل حذفه')
    }

    await prisma.requestType.delete({ where: { id: current.id } })
    await audit(request, 'request_type.delete', 'RequestType', current.id, { key })
    return { ok: true }
  })

  app.post('/:key/fields', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const { key } = z.object({ key: z.string() }).parse(request.params)
    const field = fieldSchema.parse(request.body ?? {})
    const current = await findType(request.auth.tenantId, key)

    const fields = (current.fields as unknown as { id: string }[]) ?? []
    if (fields.some(item => item.id === field.id)) {
      throw badRequest('يوجد حقل بنفس المعرّف')
    }

    const type = await prisma.requestType.update({
      where: { id: current.id },
      data: { fields: [...fields, field] as unknown as object },
    })
    await audit(request, 'request_type.field_add', 'RequestType', type.id, { field: field.id })
    return { type: toRequestTypeDto(type) }
  })

  app.patch('/:key/fields/:fieldId', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const params = z.object({ key: z.string(), fieldId: z.string() }).parse(request.params)
    const patch = fieldPatchSchema.parse(request.body ?? {})
    const current = await findType(request.auth.tenantId, params.key)

    const fields = (current.fields as unknown as { id: string }[]) ?? []
    if (!fields.some(field => field.id === params.fieldId)) {
      throw notFound('الحقل غير موجود')
    }

    const type = await prisma.requestType.update({
      where: { id: current.id },
      data: {
        fields: fields.map(field =>
          field.id === params.fieldId ? { ...field, ...patch } : field,
        ) as unknown as object,
      },
    })
    await audit(request, 'request_type.field_update', 'RequestType', type.id, {
      field: params.fieldId,
    })
    return { type: toRequestTypeDto(type) }
  })

  app.delete('/:key/fields/:fieldId', async request => {
    if (!isHr(request.auth.role)) throw forbidden()
    const params = z.object({ key: z.string(), fieldId: z.string() }).parse(request.params)
    const current = await findType(request.auth.tenantId, params.key)

    const fields = (current.fields as unknown as { id: string }[]) ?? []
    const type = await prisma.requestType.update({
      where: { id: current.id },
      data: {
        fields: fields.filter(field => field.id !== params.fieldId) as unknown as object,
      },
    })
    await audit(request, 'request_type.field_delete', 'RequestType', type.id, {
      field: params.fieldId,
    })
    return { type: toRequestTypeDto(type) }
  })
}

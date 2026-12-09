import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db.js'
import { badRequest, forbidden, notFound } from '../errors.js'
import { audit } from '../lib/audit.js'
import { toAttachmentDto, toDocumentDto } from '../lib/dto.js'
import { buildKey, deleteObject, putObject, readObject } from '../storage.js'
import { env } from '../env.js'

const isHr = (role: string) => role === 'ADMIN' || role === 'PLATFORM_ADMIN'

const uploadQuery = z.object({
  kind: z.enum(['attachment', 'document']).default('attachment'),
  employeeId: z.string().optional(),
  category: z.string().trim().optional(),
  requestId: z.string().optional(),
})

export async function uploadRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate)

  app.post('/', async request => {
    const query = uploadQuery.parse(request.query ?? {})
    const tenantId = request.auth.tenantId

    const file = await request.file()
    if (!file) throw badRequest('لم يتم إرسال أي ملف')

    const limit = env.MAX_UPLOAD_MB * 1024 * 1024
    const buffer = await file.toBuffer()
    if (!buffer.length) throw badRequest('الملف فارغ')
    if (buffer.length > limit) {
      throw badRequest(`حجم الملف يتجاوز ${env.MAX_UPLOAD_MB} ميجابايت`)
    }

    const key = buildKey(tenantId, file.filename || 'file')
    await putObject(key, buffer, file.mimetype || 'application/octet-stream')

    if (query.kind === 'document') {
      const employeeId = query.employeeId ?? request.auth.employeeId
      if (!employeeId) throw badRequest('الموظف مطلوب')
      if (!isHr(request.auth.role) && employeeId !== request.auth.employeeId) {
        throw forbidden()
      }

      const employee = await prisma.employee.findFirst({ where: { id: employeeId, tenantId } })
      if (!employee) throw notFound('الموظف غير موجود')

      const document = await prisma.employeeDocument.create({
        data: {
          tenantId,
          employeeId,
          category: query.category ?? 'other',
          name: safeName(file.filename),
          type: file.mimetype || 'application/octet-stream',
          size: buffer.length,
          storageKey: key,
        },
      })

      await audit(request, 'document.upload', 'EmployeeDocument', document.id)
      return { document: toDocumentDto(document) }
    }

    /* A request attachment can be uploaded before the request exists. */
    if (query.requestId) {
      const request_ = await prisma.request.findFirst({
        where: { id: query.requestId, tenantId },
      })
      if (!request_) throw notFound('الطلب غير موجود')
    }

    const attachment = await prisma.attachment.create({
      data: {
        tenantId,
        requestId: query.requestId ?? null,
        name: safeName(file.filename),
        size: buffer.length,
        type: file.mimetype || 'application/octet-stream',
        storageKey: key,
      },
    })

    await audit(request, 'attachment.upload', 'Attachment', attachment.id)
    return { attachment: toAttachmentDto(attachment) }
  })

  app.get('/:id/download', async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params)

    const attachment = await prisma.attachment.findFirst({
      where: { id, tenantId: request.auth.tenantId },
    })
    const document = attachment
      ? null
      : await prisma.employeeDocument.findFirst({
          where: { id, tenantId: request.auth.tenantId },
        })

    const row = attachment ?? document
    if (!row) throw notFound('الملف غير موجود')

    if (attachment) {
      /* Attachments are private to the request they belong to: HR, the
         request owner, or that employee's direct manager only. */
      if (attachment.requestId) {
        const linked = await prisma.request.findFirst({
          where: { id: attachment.requestId, tenantId: request.auth.tenantId },
          include: { employee: { select: { managerId: true } } },
        })
        if (!linked) throw notFound('الملف غير موجود')

        const allowed =
          isHr(request.auth.role) ||
          linked.employeeId === request.auth.employeeId ||
          (request.auth.role === 'MANAGER' && linked.employee.managerId === request.auth.employeeId)
        if (!allowed) throw forbidden()
      } else if (!isHr(request.auth.role)) {
        /* Not linked to a request yet: only HR may read it. */
        throw forbidden()
      }
    }

    if (document && !isHr(request.auth.role) && document.employeeId !== request.auth.employeeId) {
      if (request.auth.role !== 'MANAGER') throw forbidden()
      const employee = await prisma.employee.findFirst({
        where: { id: document.employeeId, tenantId: request.auth.tenantId },
        select: { managerId: true },
      })
      if (!employee || employee.managerId !== request.auth.employeeId) throw forbidden()
    }

    try {
      const { stream, contentType } = await readObject(row.storageKey)
      reply
        .header(
          'Content-Disposition',
          `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        )
        .type(contentType || row.type)
      return reply.send(stream)
    } catch {
      throw notFound('الملف غير متاح في التخزين')
    }
  })

  app.delete('/:id', async request => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const tenantId = request.auth.tenantId

    const attachment = await prisma.attachment.findFirst({
      where: { id, tenantId },
      include: { request: { select: { employeeId: true, status: true } } },
    })

    if (attachment) {
      if (!isHr(request.auth.role)) throw forbidden()

      await prisma.attachment.delete({ where: { id: attachment.id } })
      await deleteObject(attachment.storageKey)
      await audit(request, 'attachment.delete', 'Attachment', attachment.id)
      return { ok: true }
    }

    const document = await prisma.employeeDocument.findFirst({ where: { id, tenantId } })
    if (!document) throw notFound('الملف غير موجود')
    if (!isHr(request.auth.role) && document.employeeId !== request.auth.employeeId) {
      throw forbidden()
    }

    await prisma.employeeDocument.delete({ where: { id: document.id } })
    await deleteObject(document.storageKey)
    await audit(request, 'document.delete', 'EmployeeDocument', document.id)
    return { ok: true }
  })
}

function safeName(name?: string) {
  const cleaned = (name ?? 'file').replace(/[\\/:*?"<>|]+/g, '-').trim()
  return cleaned.slice(0, 160) || 'file'
}

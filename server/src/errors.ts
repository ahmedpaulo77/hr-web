import type { FastifyError, FastifyInstance } from 'fastify'
import { ZodError } from 'zod'

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const unauthorized = (message = 'يجب تسجيل الدخول') =>
  new AppError(401, 'UNAUTHORIZED', message)

export const forbidden = (message = 'ليس لديك صلاحية لهذا الإجراء') =>
  new AppError(403, 'FORBIDDEN', message)

export const notFound = (message = 'العنصر غير موجود') =>
  new AppError(404, 'NOT_FOUND', message)

export const badRequest = (message = 'بيانات غير صالحة', details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details)

export const conflict = (message = 'هذه القيمة مستخدمة بالفعل') =>
  new AppError(409, 'CONFLICT', message)

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'بيانات غير صالحة',
          details: error.issues,
        },
      })
    }

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      })
    }

    const prismaCode = (error as { code?: string }).code
    if (prismaCode === 'P2002') {
      return reply.status(409).send({
        error: { code: 'CONFLICT', message: 'هذه القيمة مستخدمة بالفعل' },
      })
    }
    if (prismaCode === 'P2025') {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'العنصر غير موجود' },
      })
    }
    if (prismaCode === 'P2003') {
      return reply.status(409).send({
        error: { code: 'CONFLICT', message: 'لا يمكن تنفيذ العملية لوجود بيانات مرتبطة' },
      })
    }

    if (error.validation) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'بيانات غير صالحة',
          details: error.validation,
        },
      })
    }

    const fastifyCode = (error as { code?: string }).code
    if (fastifyCode === 'FST_REQ_FILE_TOO_LARGE' || fastifyCode === 'FST_FILES_LIMIT') {
      return reply.status(413).send({
        error: { code: 'FILE_TOO_LARGE', message: 'حجم الملف أكبر من المسموح' },
      })
    }
    if (fastifyCode === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      return reply.status(400).send({
        error: { code: 'INVALID_UPLOAD', message: 'صيغة رفع الملف غير صحيحة' },
      })
    }

    const statusCode = (error as { statusCode?: number }).statusCode
    if (statusCode === 429) {
      return reply.status(429).send({
        error: { code: 'TOO_MANY_REQUESTS', message: 'عدد المحاولات كبير، حاول بعد قليل' },
      })
    }
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        error: { code: fastifyCode ?? 'REQUEST_ERROR', message: error.message },
      })
    }

    request.log.error({ err: error }, 'Unhandled request error')
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'حدث خطأ غير متوقع' },
    })
  })

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'المسار غير موجود' },
    })
  })
}

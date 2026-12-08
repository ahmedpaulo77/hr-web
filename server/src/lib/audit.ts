import type { FastifyRequest } from 'fastify'
import { prisma } from '../db.js'

/** Fire-and-forget audit trail. Never lets logging break a request. */
export async function audit(
  request: FastifyRequest,
  action: string,
  entity: string,
  entityId?: string | null,
  meta?: Record<string, unknown>,
) {
  try {
    await prisma.auditLog.create({
      data: {
        tenantId: request.auth?.tenantId ?? null,
        userId: request.auth?.userId ?? null,
        action,
        entity,
        entityId: entityId ?? null,
        meta: meta ? (meta as object) : undefined,
        ip: request.ip,
      },
    })
  } catch {
    /* ignore audit failures */
  }
}

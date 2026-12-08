import type { FastifyRequest } from 'fastify'
import { env } from '../env.js'

/** Tenant explicitly requested by `?tenant=` or the `X-Tenant` header. */
export function explicitTenantSlug(request: FastifyRequest): string | undefined {
  const header = request.headers['x-tenant']
  const query = (request.query as Record<string, unknown> | undefined)?.tenant
  const raw =
    typeof query === 'string'
      ? query
      : Array.isArray(query)
        ? query[0]
        : header
  const value = raw === undefined || raw === null ? '' : String(raw).trim().toLowerCase()
  return value || undefined
}

/** Tenant is resolved from `?tenant=`, then the `X-Tenant` header, then the default. */
export function resolveTenantSlug(request: FastifyRequest): string {
  return explicitTenantSlug(request) ?? env.DEFAULT_TENANT_SLUG
}

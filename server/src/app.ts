import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import { env } from './env.js'
import { registerErrorHandler } from './errors.js'
import { registerAuth } from './auth/plugin.js'
import { authRoutes } from './auth/routes.js'
import { employeeRoutes } from './modules/employees.js'
import { organizationRoutes } from './modules/organization.js'
import { settingsRoutes, publicTenantRoutes } from './modules/settings.js'
import { requestTypeRoutes } from './modules/request-types.js'
import { requestRoutes } from './modules/requests.js'
import { hrRoutes } from './modules/hr.js'
import { uploadRoutes } from './modules/uploads.js'
import { platformRoutes } from './modules/platform.js'

const allowedOrigins = env.CORS_ORIGIN.split(',')
  .map(origin => origin.trim())
  .filter(Boolean)

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    },
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  })

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true)
      if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return callback(null, true)
      }
      if (/^https?:\/\/localhost(:\d+)?$/.test(origin)) return callback(null, true)
      return callback(null, false)
    },
    credentials: true,
  })

  await app.register(jwt, { secret: env.JWT_SECRET })

  await app.register(rateLimit, {
    max: 400,
    timeWindow: '1 minute',
  })

  await app.register(multipart, {
    limits: {
      fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
      files: 5,
    },
  })

  registerErrorHandler(app)
  registerAuth(app)

  app.get('/', async () => ({
    name: 'HR Portal API',
    status: 'ok',
    version: '0.1.0',
  }))

  app.get('/api/health', async () => ({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  }))

  await app.register(publicTenantRoutes, { prefix: '/api/public' })
  await app.register(authRoutes, { prefix: '/api/auth' })
  await app.register(employeeRoutes, { prefix: '/api/employees' })
  await app.register(organizationRoutes, { prefix: '/api/organization' })
  await app.register(settingsRoutes, { prefix: '/api/settings' })
  await app.register(requestTypeRoutes, { prefix: '/api/request-types' })
  await app.register(requestRoutes, { prefix: '/api/requests' })
  await app.register(hrRoutes, { prefix: '/api/hr' })
  await app.register(uploadRoutes, { prefix: '/api/uploads' })
  await app.register(platformRoutes, { prefix: '/api/platform' })

  return app
}

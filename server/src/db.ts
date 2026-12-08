import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client.js'
import { env } from './env.js'

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: 5,
  // Neon suspends idle computes; keep the pool short-lived so stale sockets
  // are not reused, and allow enough time for a cold wake-up.
  idleTimeoutMillis: 5_000,
  connectionTimeoutMillis: 25_000,
  keepAlive: true,
})

export const prisma = new PrismaClient({ adapter })

export type { Prisma } from './generated/prisma/client.js'

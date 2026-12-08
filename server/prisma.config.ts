import 'dotenv/config'
import { defineConfig } from 'prisma/config'

/**
 * Prisma 7 reads the CLI connection from here.
 * The API runtime uses DATABASE_URL (pooled) in src/db.ts;
 * migrations use DIRECT_URL (unpooled) when it exists.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url:
      process.env.DIRECT_URL ??
      process.env.DATABASE_URL ??
      'postgresql://localhost:5432/hr_portal',
  },
})

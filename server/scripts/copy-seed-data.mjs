import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '..', '..')
const outDir = resolve(here, '..', 'prisma', 'data')
mkdirSync(outDir, { recursive: true })

const read = p => readFileSync(resolve(webRoot, p), 'utf8')
const write = (name, content) => writeFileSync(resolve(outDir, name), content, 'utf8')

// 1. Types copy
write('types.ts', read('src/types/index.ts'))

// 2. Request catalogue
let requestTypes = read('src/data/requestTypes.ts')
requestTypes = requestTypes.replace("import type { ApprovalRole } from '@/types'", "import type { ApprovalRole } from './types.js'")
write('requestTypes.ts', requestTypes)

// 3. Employees
let employees = read('src/data/employees.ts')
employees = employees.replace("import type { Employee } from '@/types'", "import type { Employee } from './types.js'")
write('employees.ts', employees)

// 4. Seed requests
let seedRequests = read('src/data/seedRequests.ts')
seedRequests = seedRequests
  .replace("import type { RequestRecord, RequestStatus, TimelineEvent } from '@/types'", "import type { RequestRecord, RequestStatus, TimelineEvent } from './types.js'")
  .replace("import { getEmployeeByEmail } from '@/data/employees'", "import { getEmployeeByEmail } from './employees.js'")
  .replace("import { getRequestType } from '@/data/requestTypes'", "import { getRequestType } from './requestTypes.js'")
write('seedRequests.ts', seedRequests)

console.log('Seed data written to', outDir)

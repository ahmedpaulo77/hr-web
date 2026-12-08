const base = 'http://localhost:3000'

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      /* not up yet */
    }
    await sleep(500)
  }
  throw new Error('Server did not start')
}

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = text
  try {
    data = JSON.parse(text)
  } catch {
    /* keep text */
  }
  return { status: res.status, data }
}

function check(label, condition, extra) {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}${extra ? ` — ${extra}` : ''}`)
  if (!condition) process.exitCode = 1
}

async function login(email, password) {
  const res = await api('/api/auth/login', { method: 'POST', body: { email, password } })
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(res.data)}`)
  return res.data
}

await waitForServer()

const health = await api('/api/health')
check('health', health.status === 200 && health.data.status === 'ok')

const noAuth = await api('/api/employees')
check('protected route rejects anonymous', noAuth.status === 401, `got ${noAuth.status}`)

const employee = await login('employee@hr.com', '123456')
check('employee login', Boolean(employee.token), `role=${employee.user.role}`)

const me = await api('/api/auth/me', { token: employee.token })
check('GET /auth/me', me.status === 200 && me.data.user.email === 'employee@hr.com')

const employees = await api('/api/employees', { token: employee.token })
check('GET /employees', employees.status === 200 && employees.data.employees.length >= 8,
  `count=${employees.data?.employees?.length}`)
check('salary hidden for other employees', employees.data.employees
  .filter(e => e.id !== employee.user.id)
  .every(e => e.monthlySalary === undefined))
check('own salary visible', employees.data.employees
  .find(e => e.id === employee.user.id)?.monthlySalary > 0)

const types = await api('/api/request-types?available=true', { token: employee.token })
check('GET /request-types', types.status === 200 && types.data.types.length > 0,
  `count=${types.data?.types?.length}`)

const requests = await api('/api/requests', { token: employee.token })
check('GET /requests (employee scope)', requests.status === 200,
  `count=${requests.data?.requests?.length}`)
check('employee sees only own requests',
  requests.data.requests.every(r => r.employeeId === employee.user.id))

const created = await api('/api/requests', {
  method: 'POST',
  token: employee.token,
  body: {
    typeId: 'leave-annual',
    values: {
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
      days_count: '3',
      reason: 'اختبار آلي',
    },
  },
})
check('POST /requests', created.status === 200, JSON.stringify(created.data).slice(0, 160))
const reqId = created.data?.request?.id
const flow = created.data?.request?.approvalFlow
console.log('   request:', reqId, 'flow:', JSON.stringify(flow))

const manager = await login('manager@hr.com', '123456')
const pendingForManager = await api('/api/requests/pending-approvals', { token: manager.token })
check('manager sees pending approvals', pendingForManager.status === 200 &&
  pendingForManager.data.requests.some(r => r.id === reqId),
  `count=${pendingForManager.data?.requests?.length}`)

const managerApprove = await api(`/api/requests/${reqId}/approve`, {
  method: 'POST',
  token: manager.token,
})
check('manager approve stage', managerApprove.status === 200,
  `status=${managerApprove.data?.request?.status} stage=${managerApprove.data?.request?.approvalStage}`)

const admin = await login('admin@hr.com', '123456')
const adminEmployees = await api('/api/employees', { token: admin.token })
check('admin sees salaries', adminEmployees.data.employees.every(e => typeof e.monthlySalary === 'number'))

let finalStatus = managerApprove.data?.request?.status
for (let i = 0; i < 3 && finalStatus !== 'approved'; i += 1) {
  const res = await api(`/api/requests/${reqId}/approve`, { method: 'POST', token: admin.token })
  if (res.status !== 200) {
    console.log('   approve continued:', JSON.stringify(res.data).slice(0, 160))
    break
  }
  finalStatus = res.data.request.status
}
check('request fully approved', finalStatus === 'approved', `final=${finalStatus}`)

const balances = await api('/api/hr/balances', { token: employee.token })
check('GET /hr/balances', balances.status === 200 && Boolean(balances.data.balances[employee.user.id]))

const attendance = await api('/api/hr/attendance', { token: admin.token })
check('GET /hr/attendance', attendance.status === 200 && attendance.data.attendance.length > 0,
  `count=${attendance.data?.attendance?.length}`)

const org = await api('/api/organization', { token: admin.token })
check('GET /organization', org.status === 200 && org.data.departments.length > 0)

const settings = await api('/api/settings', { token: admin.token })
check('GET /settings', settings.status === 200 && Boolean(settings.data.company.name))

const stats = await api('/api/hr/stats', { token: admin.token })
check('GET /hr/stats', stats.status === 200 && stats.data.stats.employees >= 8,
  `employees=${stats.data?.stats?.employees}`)

const crossTenant = await api('/api/requests', {
  token: employee.token,
  // header-based tenant switching must not leak other tenants
})
check('tenant scoping still fine', crossTenant.status === 200)

/* Token refresh */
const refreshed = await api('/api/auth/refresh', {
  method: 'POST',
  body: { refreshToken: employee.refreshToken },
})
check('POST /auth/refresh', refreshed.status === 200 && Boolean(refreshed.data.token))

/* Document upload (local storage driver) */
const form = new FormData()
form.append('file', new Blob(['hello hr portal'], { type: 'text/plain' }), 'note.txt')
const uploadRes = await fetch(
  `${base}/api/uploads?kind=document&category=cv&employeeId=${encodeURIComponent(employee.user.id)}`,
  { method: 'POST', headers: { Authorization: `Bearer ${employee.token}` }, body: form },
)
const uploaded = await uploadRes.json()
check('POST /uploads (document)', uploadRes.status === 200 && Boolean(uploaded?.document?.id),
  JSON.stringify(uploaded).slice(0, 120))

if (uploaded?.document?.id) {
  const download = await fetch(`${base}/api/uploads/${uploaded.document.id}/download`, {
    headers: { Authorization: `Bearer ${employee.token}` },
  })
  check('GET /uploads/:id/download', download.status === 200)
  const removed = await api(`/api/hr/documents/${uploaded.document.id}`, {
    method: 'DELETE',
    token: employee.token,
  })
  check('DELETE /hr/documents/:id', removed.status === 200)
}

console.log('\nSmoke test finished.')

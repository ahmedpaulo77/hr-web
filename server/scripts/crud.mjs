/* Admin CRUD smoke test. Run while the API is up: node scripts/crud.mjs */
const base = 'http://localhost:3000/api'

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
  try { data = JSON.parse(text) } catch { /* text */ }
  return { status: res.status, data }
}

const check = (label, ok, extra) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ` — ${extra}` : ''}`)
  if (!ok) process.exitCode = 1
}

const login = await api('/auth/login', {
  method: 'POST',
  body: { email: 'admin@hr.com', password: '123456' },
})
const token = login.data.token
check('admin login', Boolean(token))

/* ── Employee CRUD ── */
const stamp = Date.now().toString().slice(-6)
const created = await api('/employees', {
  method: 'POST',
  token,
  body: {
    name: 'موظف اختبار',
    email: `test.${stamp}@example.com`,
    employeeNumber: `TST-${stamp}`,
    department: 'تقنية المعلومات',
    position: 'مطور برمجيات',
    location: 'الرياض',
    nationality: 'سعودي',
    hireDate: '2024-01-15',
    monthlySalary: 9000,
    role: 'employee',
    status: 'active',
  },
})
check('create employee', created.status === 200, JSON.stringify(created.data).slice(0, 120))
const employeeId = created.data?.employee?.id
check('temporary password returned', typeof created.data?.temporaryPassword === 'string')

if (employeeId) {
  const patched = await api(`/employees/${employeeId}`, {
    method: 'PATCH',
    token,
    body: { position: 'مطور أول', monthlySalary: 9500 },
  })
  check('update employee', patched.status === 200 && patched.data.employee.position === 'مطور أول')

  const toggled = await api(`/employees/${employeeId}/status`, { method: 'POST', token })
  check('toggle employee status', toggled.status === 200 && toggled.data.employee.status === 'inactive')

  const removed = await api(`/employees/${employeeId}`, { method: 'DELETE', token })
  check('delete employee', removed.status === 200)
}

/* ── Departments ── */
const depName = `قسم اختبار ${stamp}`
let res = await api('/organization/departments', { method: 'POST', token, body: { name: depName } })
check('create department', res.status === 200 && res.data.departments.includes(depName))
res = await api(`/organization/departments/${encodeURIComponent(depName)}`, {
  method: 'PATCH',
  token,
  body: { name: `${depName} محدث` },
})
check('rename department', res.status === 200 && res.data.departments.some(name => name.endsWith('محدث')))
res = await api(`/organization/departments/${encodeURIComponent(`${depName} محدث`)}`, {
  method: 'DELETE',
  token,
})
check('delete department', res.status === 200)

/* ── Request types ── */
const key = `test-type-${stamp}`
res = await api('/request-types', {
  method: 'POST',
  token,
  body: {
    id: key,
    title: 'نوع اختبار',
    description: 'للاختبار الآلي',
    color: '#7c3aed',
    category: 'hr',
    fields: [{ id: 'note', label: 'ملاحظة', type: 'text', required: false }],
  },
})
check('create request type', res.status === 200)

res = await api(`/request-types/${key}/fields`, {
  method: 'POST',
  token,
  body: { id: 'extra', label: 'حقل إضافي', type: 'text', required: true },
})
check('add request field', res.status === 200 && res.data.type.fields.length === 2)

res = await api(`/request-types/${key}/fields/extra`, {
  method: 'PATCH',
  token,
  body: { label: 'حقل محدث' },
})
check('update request field', res.status === 200 && res.data.type.fields[1].label === 'حقل محدث')

res = await api(`/request-types/${key}/toggle`, { method: 'POST', token })
check('toggle request type', res.status === 200)

res = await api(`/request-types/${key}`, { method: 'DELETE', token })
check('delete request type', res.status === 200)

/* ── Settings ── */
const before = await api('/settings', { token })
res = await api('/settings', {
  method: 'PATCH',
  token,
  body: { company: { ...before.data.company, phone: '0500000000' } },
})
check('update settings', res.status === 200 && res.data.company.phone === '0500000000')
await api('/settings', { method: 'PATCH', token, body: { company: before.data.company } })

console.log('\nCRUD test finished.')

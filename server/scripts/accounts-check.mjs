/*
 * End-to-end check for the employee account lifecycle:
 *   HR creates an employee -> temporary password -> forced change ->
 *   session survives the change -> HR reset -> bulk CSV import.
 *
 * Requires the API to be running and the demo tenant seeded:
 *   node scripts/accounts-check.mjs
 */

const BASE = process.env.API_BASE ?? 'http://localhost:3000/api'
const stamp = String(Date.now()).slice(-6)
const createdIds = []

let passed = 0
let failed = 0

function pass(message, extra) {
  passed += 1
  console.log(`PASS  ${message}${extra ? ` — ${extra}` : ''}`)
}

function fail(message, extra) {
  failed += 1
  console.log(`FAIL  ${message}${extra ? ` — ${extra}` : ''}`)
}

async function call(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let data = null
  try {
    data = await response.json()
  } catch {
    /* empty body */
  }
  return { status: response.status, data }
}

function code(result) {
  return result.data?.error?.code ?? ''
}

async function login(email, password) {
  return call('/auth/login', { method: 'POST', body: { email, password } })
}

async function main() {
  /* ── HR session ── */
  const admin = await login('admin@hr.com', '123456')
  if (admin.status !== 200) throw new Error('تعذّر دخول حساب الموارد البشرية للاختبار')
  const adminToken = admin.data.token
  pass('HR login')

  const employeeEmail = `flow.${stamp}@example.com`
  const employeeNumber = `FLOW-${stamp}`
  const newPassword = 'NewPass12345'

  /* ── 1. HR creates an employee with a temporary password ── */
  const created = await call('/employees', {
    token: adminToken,
    method: 'POST',
    body: {
      name: 'موظف اختبار الحساب',
      email: employeeEmail,
      employeeNumber,
      department: 'تقنية المعلومات',
      position: 'مطور برمجيات',
      location: 'الرياض - المقر الرئيسي',
      nationality: 'سعودي',
      hireDate: '2026-01-01',
      monthlySalary: 5000,
      role: 'employee',
      status: 'active',
    },
  })
  if (created.status !== 200) throw new Error(`فشل إنشاء الموظف: ${JSON.stringify(created.data)}`)
  createdIds.push(created.data.employee.id)
  const temporaryPassword = created.data.temporaryPassword
  temporaryPassword
    ? pass('employee created, temporary password returned')
    : fail('employee created without temporary password')

  /* ── 2. First login is forced into the change-password screen ── */
  const firstLogin = await login(employeeEmail, temporaryPassword)
  firstLogin.status === 200 ? pass('employee login with temporary password') : fail('temporary password login', firstLogin.status)
  firstLogin.data?.user?.mustChangePassword === true
    ? pass('mustChangePassword flag is set')
    : fail('mustChangePassword flag missing')
  const employeeToken = firstLogin.data?.token
  const employeeRefresh = firstLogin.data?.refreshToken

  const blocked = await call('/employees', { token: employeeToken })
  blocked.status === 403 && code(blocked) === 'PASSWORD_CHANGE_REQUIRED'
    ? pass('company endpoints blocked until password changes')
    : fail('company endpoints not blocked', `${blocked.status} ${code(blocked)}`)

  /* ── 3. Change password; current session must survive ── */
  const changed = await call('/auth/change-password', {
    token: employeeToken,
    method: 'POST',
    body: {
      currentPassword: temporaryPassword,
      newPassword,
      refreshToken: employeeRefresh,
    },
  })
  changed.status === 200 ? pass('change password') : fail('change password', changed.status)

  const allowed = await call('/employees', { token: employeeToken })
  allowed.status === 200 ? pass('company endpoints unlocked after change') : fail('endpoints still blocked', allowed.status)

  const refreshed = await call('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: employeeRefresh },
  })
  refreshed.status === 200 && refreshed.data?.user?.mustChangePassword === false
    ? pass('current session refresh token stays valid')
    : fail('refresh token revoked by own password change', `${refreshed.status}`)

  const oldLogin = await login(employeeEmail, temporaryPassword)
  oldLogin.status === 401 ? pass('old temporary password rejected') : fail('old password still works', oldLogin.status)

  /* ── 4. HR resets the password ── */
  const reset = await call(`/employees/${created.data.employee.id}/reset-password`, {
    token: adminToken,
    method: 'POST',
  })
  reset.status === 200 && reset.data?.temporaryPassword
    ? pass('HR reset password returns a new temporary password')
    : fail('HR reset password', reset.status)
  const resetPassword = reset.data?.temporaryPassword

  const resetLogin = await login(employeeEmail, resetPassword)
  resetLogin.status === 200 && resetLogin.data?.user?.mustChangePassword === true
    ? pass('reset password forces a new password change')
    : fail('reset password login/flag', resetLogin.status)

  /* ── 5. Bulk import ── */
  const importRows = [0, 1].map(index => ({
    name: `موظف مستورد ${index + 1}`,
    email: `import.${stamp}.${index}@example.com`,
    employeeNumber: `IMP-${stamp}-${index}`,
    department: 'المالية',
    position: 'محاسب',
    hireDate: '2026-02-01',
    monthlySalary: 6000,
    role: 'employee',
  }))

  const imported = await call('/employees/import', {
    token: adminToken,
    method: 'POST',
    body: { rows: importRows },
  })
  imported.status === 200 && imported.data?.count === 2 && imported.data?.credentials?.length === 2
    ? pass('bulk import creates employees with one-time credentials')
    : fail('bulk import', `${imported.status} ${JSON.stringify(imported.data)}`)

  const importedEmails = new Set(importRows.map(row => row.email))
  const importedEmployees = await call('/employees', { token: adminToken })
  const importedIds = (importedEmployees.data?.employees ?? [])
    .filter(employee => importedEmails.has(employee.email))
    .map(employee => employee.id)
  createdIds.push(...importedIds)

  const firstImported = imported.data?.credentials?.[0]
  if (firstImported) {
    const importedLogin = await login(firstImported.email, firstImported.temporaryPassword)
    importedLogin.status === 200 && importedLogin.data?.user?.mustChangePassword === true
      ? pass('imported employee can sign in and is forced to change password')
      : fail('imported employee login', importedLogin.status)
  }

  /* ── Cleanup ── */
  let cleaned = 0
  for (const id of createdIds) {
    const removed = await call(`/employees/${id}`, { token: adminToken, method: 'DELETE' })
    if (removed.status === 200) cleaned += 1
  }
  cleaned === createdIds.length
    ? pass('cleanup', `${cleaned} employees removed`)
    : fail('cleanup', `${cleaned}/${createdIds.length} removed`)
}

main()
  .then(() => {
    console.log(`\nDone: ${passed} passed, ${failed} failed.`)
    process.exit(failed ? 1 : 0)
  })
  .catch(error => {
    console.error(`\nERROR: ${error.message}`)
    process.exit(1)
  })

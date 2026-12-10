/* Platform (super admin) API check. Run: node --env-file=.env scripts/platform-check.mjs */
const base = 'http://localhost:3000/api'
const stamp = Date.now().toString().slice(-6)
const slug = `qa-${stamp}`
const adminEmail = `qa.${stamp}@example.com`
const adminPassword = 'QaPass12345!'
let token = null

const req = async (path, options = {}) => {
  const headers = { ...(options.headers ?? {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  let body = options.body
  if (body && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  const res = await fetch(base + path, { ...options, headers, body })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

const login = async (email, password, tenant) => {
  token = null
  let res
  /* Neon may cold-start and time out the first query; retry transient 5xx. */
  for (let attempt = 0; attempt < 4; attempt += 1) {
    res = await req('/auth/login', {
      method: 'POST',
      body: { email, password, ...(tenant ? { tenant } : {}) },
    })
    if (res.status < 500) break
    await new Promise(resolve => setTimeout(resolve, 1500))
  }
  if (res.status === 200) token = res.data.token
  return res
}

let failures = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`)
  if (!ok) failures += 1
}

for (let i = 0; i < 90; i += 1) {
  try {
    const res = await fetch(base + '/health')
    if (res.ok) break
  } catch { /* booting */ }
  await new Promise(resolve => setTimeout(resolve, 1000))
}

/* ── 1. platform owner login ── */
const ownerEmail = (process.env.PLATFORM_ADMIN_EMAIL ?? 'owner@hrportal.local').toLowerCase()
const ownerPassword = process.env.PLATFORM_ADMIN_PASSWORD ?? 'ChangeMe123!'
const ownerLogin = await login(ownerEmail, ownerPassword)
check('platform owner login', ownerLogin.status === 200, ownerLogin.status === 200 ? ownerLogin.data.user.role : JSON.stringify(ownerLogin.data))
check('owner role is platform_admin', ownerLogin.data?.user?.role === 'platform_admin')

const stats = await req('/platform/stats')
check('GET /platform/stats', stats.status === 200 && typeof stats.data.tenantCount === 'number', JSON.stringify(stats.data))

const list = await req('/platform/tenants')
check('GET /platform/tenants', list.status === 200 && Array.isArray(list.data.tenants))

/* ── 2. regular admin is rejected ── */
await login('admin@hr.com', '123456')
const denied = await req('/platform/tenants')
check('company admin gets 403 on platform routes', denied.status === 403, String(denied.status))

/* ── 3. create a tenant ── */
await login(ownerEmail, ownerPassword)
const created = await req('/platform/tenants', {
  method: 'POST',
  body: {
    name: 'شركة اختبار المنصة',
    slug,
    adminName: 'مسؤول اختبار',
    adminEmail,
    adminPassword,
    plan: 'pro',
  },
})
check('POST /platform/tenants', created.status === 200, JSON.stringify(created.data).slice(0, 200))
const tenantId = created.data?.tenant?.id

const listAfter = await req('/platform/tenants')
const row = listAfter.data.tenants.find(t => t.slug === slug)
check('new tenant appears in list', Boolean(row), row ? `users=${row.userCount} employees=${row.employeeCount}` : '')

/* ── 4. new tenant admin can sign in and is fully provisioned ── */
const clientLogin = await login(adminEmail, adminPassword)
check('new tenant admin login by email (no ?tenant)', clientLogin.status === 200, clientLogin.status === 200 ? clientLogin.data.user.companyId : JSON.stringify(clientLogin.data))
check('new admin role is admin', clientLogin.data?.user?.role === 'admin')

const [clientEmployees, clientTypes, clientOrg, clientRequests, clientSettings] = await Promise.all([
  req('/employees'),
  req('/request-types'),
  req('/organization'),
  req('/requests'),
  req('/settings'),
])
check('new tenant has 0 employees', clientEmployees.data?.employees?.length === 0)
check('new tenant has 31 request types', clientTypes.data?.types?.length === 31, String(clientTypes.data?.types?.length))
check('new tenant has departments', (clientOrg.data?.departments?.length ?? 0) >= 5, `${clientOrg.data?.departments?.length} departments`)
check('new tenant has no requests', clientRequests.data?.requests?.length === 0)
check('new tenant settings isolated', clientSettings.data?.company?.name === 'شركة اختبار المنصة')

/* ── 5. validation errors ── */
await login(ownerEmail, ownerPassword)
const dupSlug = await req('/platform/tenants', {
  method: 'POST',
  body: { name: 'مكرر', slug, adminName: 'مسؤول', adminEmail: `other.${stamp}@example.com`, adminPassword },
})
check('duplicate slug rejected', dupSlug.status === 400, JSON.stringify(dupSlug.data).slice(0, 120))

const dupEmail = await req('/platform/tenants', {
  method: 'POST',
  body: { name: 'مكرر', slug: `qa2-${stamp}`, adminName: 'مسؤول', adminEmail, adminPassword },
})
check('duplicate admin email rejected', dupEmail.status === 400, JSON.stringify(dupEmail.data).slice(0, 120))

const badSlug = await req('/platform/tenants', {
  method: 'POST',
  body: { name: 'مكرر', slug: 'BAD SLUG!', adminName: 'مسؤول', adminEmail: `bad.${stamp}@example.com`, adminPassword },
})
check('invalid slug rejected', badSlug.status === 400)

const missing = await req('/platform/tenants/does-not-exist', { method: 'PATCH', body: { status: 'SUSPENDED' } })
check('PATCH unknown tenant returns 404', missing.status === 404, String(missing.status))

/* ── 6. suspend blocks the company but not the platform owner ── */
const suspend = await req(`/platform/tenants/${tenantId}`, { method: 'PATCH', body: { status: 'SUSPENDED' } })
check('suspend tenant', suspend.status === 200 && suspend.data.tenant.status === 'SUSPENDED')

const blocked = await login(adminEmail, adminPassword)
check('suspended tenant login blocked', blocked.status === 403, `${blocked.status} ${blocked.data?.error?.code ?? ''}`)

/* The failed login cleared the test token; sign the owner back in. */
await login(ownerEmail, ownerPassword)
const ownerStillWorks = await req('/platform/tenants')
check('platform owner still works after suspension', ownerStillWorks.status === 200)

const reactivate = await req(`/platform/tenants/${tenantId}`, { method: 'PATCH', body: { status: 'ACTIVE' } })
check('reactivate tenant', reactivate.status === 200 && reactivate.data.tenant.status === 'ACTIVE')

const clientBack = await login(adminEmail, adminPassword)
check('reactivated tenant can log in', clientBack.status === 200)

/* ── 7. cannot suspend the platform account's own tenant ── */
await login(ownerEmail, ownerPassword)
const ownerCompany = (await req('/auth/me')).data.user.companyId
const ownTenants = (await req('/platform/tenants')).data.tenants
const own = ownTenants.find(t => t.slug === ownerCompany)
const ownSuspend = await req(`/platform/tenants/${own.id}`, { method: 'PATCH', body: { status: 'SUSPENDED' } })
check('cannot suspend own platform tenant', ownSuspend.status === 400, JSON.stringify(ownSuspend.data).slice(0, 120))

/* ── 8. delete requires the exact slug and removes the tenant ── */
const delWrong = await req(`/platform/tenants/${tenantId}?confirm=wrong-slug`, { method: 'DELETE' })
check('delete requires exact slug', delWrong.status === 400, String(delWrong.status))

const delOwn = await req(`/platform/tenants/${own.id}?confirm=${own.slug}`, { method: 'DELETE' })
check('cannot delete own platform tenant', delOwn.status === 400, JSON.stringify(delOwn.data).slice(0, 120))

const del = await req(`/platform/tenants/${tenantId}?confirm=${slug}`, { method: 'DELETE' })
check('delete tenant', del.status === 200, JSON.stringify(del.data).slice(0, 120))

const afterDelete = await req('/platform/tenants')
check('deleted tenant is gone', !afterDelete.data.tenants.some(t => t.id === tenantId))

console.log('\nCreated tenant:', slug, tenantId)
console.log(failures ? `${failures} checks failed.` : 'Platform checks finished.')
process.exitCode = failures ? 1 : 0

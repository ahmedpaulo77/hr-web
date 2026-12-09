import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Buildings, Plus, PauseCircle, PlayCircle, X, Copy, Check,
  Eye, EyeSlash, WarningCircle, CheckCircle, ArrowSquareOut, Trash,
} from '@phosphor-icons/react'
import { apiGet, apiPost, apiPatch, apiDelete } from '@/lib/api'
import { useAuthStore } from '@/store/authStore'

interface Tenant {
  id: string
  slug: string
  name: string
  status: 'ACTIVE' | 'SUSPENDED'
  plan: string
  employeeCount: number
  userCount: number
  createdAt: string
}

interface NewTenantForm {
  name: string
  slug: string
  adminName: string
  adminEmail: string
  adminPassword: string
  plan: 'starter' | 'pro' | 'enterprise'
}

type Notice = { type: 'ok' | 'err'; text: string } | null
type CreatedTenant = { name: string; slug: string; email: string; password: string } | null

const empty: NewTenantForm = {
  name: '', slug: '', adminName: '', adminEmail: '', adminPassword: '', plan: 'starter',
}

const loginLinkFor = (slug: string) => {
  if (typeof window === 'undefined') return `/?tenant=${slug}#/login`
  return `${window.location.origin}${window.location.pathname}?tenant=${encodeURIComponent(slug)}#/login`
}

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)

const generatePassword = () => {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 14)
}

export default function Tenants() {
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<NewTenantForm>(empty)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [created, setCreated] = useState<CreatedTenant>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Tenant | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const ownCompany = useAuthStore(state => state.user?.companyId)

  const load = () => {
    setLoading(true)
    apiGet<{ tenants: Tenant[] }>('/platform/tenants')
      .then(r => setTenants(r.tenants))
      .catch(err => setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر تحميل الشركات',
      }))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    if (searchParams.get('action') === 'new') {
      setShowForm(true)
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setNotice(null)
    setCreated(null)
    try {
      const submitted = { ...form }
      const result = await apiPost<{ tenant: { slug: string; name: string } }>('/platform/tenants', form)
      setForm(empty)
      setShowForm(false)
      /* Keep the credentials on screen once: the password is not stored
         anywhere readable after this point. */
      setCreated({
        name: result.tenant.name,
        slug: result.tenant.slug,
        email: submitted.adminEmail,
        password: submitted.adminPassword,
      })
      load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حدث خطأ')
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = async (tenant: Tenant) => {
    const newStatus = tenant.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
    setBusyId(tenant.id)
    setNotice(null)
    try {
      await apiPatch(`/platform/tenants/${tenant.id}`, { status: newStatus })
      setNotice({
        type: 'ok',
        text: newStatus === 'ACTIVE'
          ? `تم تفعيل "${tenant.name}" ويمكن لحساباتها الدخول الآن.`
          : `تم إيقاف "${tenant.name}"؛ لن تتمكن حساباتها من الدخول.`,
      })
      load()
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'تعذّر تحديث الحالة' })
    } finally {
      setBusyId(null)
    }
  }

  const openDelete = (tenant: Tenant) => {
    setDeleteTarget(tenant)
    setDeleteConfirm('')
    setNotice(null)
  }

  const closeDelete = () => {
    setDeleteTarget(null)
    setDeleteConfirm('')
  }

  const deleteTenant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleting(true)
    try {
      await apiDelete(`/platform/tenants/${target.id}?confirm=${encodeURIComponent(deleteConfirm.trim())}`)
      if (created?.slug === target.slug) setCreated(null)
      setNotice({ type: 'ok', text: `تم حذف "${target.name}" وكل بياناتها نهائياً.` })
      closeDelete()
      load()
    } catch (err: unknown) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'تعذّر حذف الشركة' })
    } finally {
      setDeleting(false)
    }
  }

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(current => (current === key ? null : current)), 1800)
    } catch {
      setNotice({ type: 'err', text: 'تعذّر النسخ من المتصفح' })
    }
  }

  const planBadge = (plan: string) => {
    const map: Record<string, string> = {
      starter: 'bg-white/10 text-white/50',
      pro: 'bg-violet-500/20 text-violet-300',
      enterprise: 'bg-amber-500/20 text-amber-300',
    }
    return map[plan] ?? 'bg-white/10 text-white/50'
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-white font-black text-lg">الشركات المسجلة</h2>
        <button
          onClick={() => { setShowForm(true); setNotice(null) }}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-500 text-white font-bold text-sm hover:bg-violet-600 transition-all"
        >
          <Plus size={16} weight="bold" />
          شركة جديدة
        </button>
      </div>

      {notice && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium border ${
          notice.type === 'ok'
            ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
            : 'bg-red-500/10 border-red-500/20 text-red-400'
        }`}>
          {notice.type === 'ok'
            ? <CheckCircle size={17} weight="fill" className="flex-shrink-0 mt-0.5" />
            : <WarningCircle size={17} weight="fill" className="flex-shrink-0 mt-0.5" />}
          <span className="break-all">{notice.text}</span>
        </div>
      )}

      {created && (
        <div className="glass border-gradient p-5 animate-fade-up">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <CheckCircle size={20} weight="fill" className="text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="font-black text-white">تم إنشاء "{created.name}"</h3>
                <p className="text-xs text-white/40 mt-1">
                  انسخ بيانات الدخول وسلّمها لمدير الشركة، ثم اطلب منه تغيير كلمة المرور بعد أول دخول.
                  لن تُعرض كلمة المرور مرة أخرى.
                </p>
              </div>
            </div>
            <button
              onClick={() => setCreated(null)}
              className="text-white/30 hover:text-white/70 transition-colors"
              title="إغلاق"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {([
              { key: 'created-link', label: 'رابط الدخول', value: loginLinkFor(created.slug) },
              { key: 'created-email', label: 'بريد المدير', value: created.email },
              { key: 'created-password', label: 'كلمة المرور', value: created.password },
            ]).map(row => (
              <div
                key={row.key}
                className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-white/30 uppercase tracking-wider">{row.label}</p>
                  <p className="text-sm text-white/80 font-mono break-all" dir="ltr">{row.value}</p>
                </div>
                <button
                  onClick={() => copyText(row.key, row.value)}
                  className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-white/5 text-white/50 hover:text-white/80 hover:bg-white/10 transition-all flex-shrink-0"
                >
                  {copied === row.key ? <Check size={13} weight="bold" /> : <Copy size={13} />}
                  {copied === row.key ? 'تم النسخ' : 'نسخ'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* New Tenant Form */}
      {showForm && (
        <div className="glass border-gradient p-6 animate-fade-up">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-black text-white">إضافة شركة جديدة</h3>
              <p className="text-xs text-white/35 mt-1">
                تُنشأ الشركة مع 31 نوع طلب وأقسام ومسميات جاهزة. تظهر بيانات الموظفين لاحقاً من لوحة الشركة.
              </p>
            </div>
            <button onClick={() => { setShowForm(false); setError(null) }} className="text-white/30 hover:text-white/70 transition-colors">
              <X size={20} />
            </button>
          </div>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Company Info */}
            <div className="space-y-1">
              <label className="text-xs text-white/40 font-semibold">اسم الشركة</label>
              <input
                required
                value={form.name}
                onChange={e => setForm(f => ({
                  ...f,
                  name: e.target.value,
                  slug: slugify(e.target.value) || f.slug,
                }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
                placeholder="مثال: شركة النور"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 font-semibold">الرابط المختصر (slug)</label>
              <input
                required
                value={form.slug}
                onChange={e => setForm(f => ({ ...f, slug: slugify(e.target.value) }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50 font-mono"
                placeholder="al-nour"
                dir="ltr"
                pattern="[a-z0-9][a-z0-9\-]{1,31}"
                title="حروف إنجليزية صغيرة وأرقام وشرطة فقط (2-32 حرفاً)"
              />
              <p className="text-[11px] text-white/25">يُستخدم في رابط دخول الشركة. اكتبه يدوياً إن كان الاسم عربياً.</p>
            </div>
            {/* Admin Info */}
            <div className="space-y-1">
              <label className="text-xs text-white/40 font-semibold">اسم مدير الشركة</label>
              <input
                required
                value={form.adminName}
                onChange={e => setForm(f => ({ ...f, adminName: e.target.value }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
                placeholder="أحمد محمد"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 font-semibold">بريد المدير</label>
              <input
                required
                type="email"
                value={form.adminEmail}
                onChange={e => setForm(f => ({ ...f, adminEmail: e.target.value }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
                placeholder="admin@company.com"
                dir="ltr"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 font-semibold">كلمة مرور المدير</label>
              <div className="relative">
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  minLength={8}
                  value={form.adminPassword}
                  onChange={e => setForm(f => ({ ...f, adminPassword: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 pl-20 text-white text-sm outline-none focus:border-violet-500/50"
                  placeholder="8 أحرف على الأقل"
                  dir="ltr"
                />
                <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="p-1.5 text-white/35 hover:text-white/70"
                    title={showPassword ? 'إخفاء' : 'إظهار'}
                  >
                    {showPassword ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setForm(f => ({ ...f, adminPassword: generatePassword() })); setShowPassword(true) }}
                    className="px-2 py-1 rounded-md bg-violet-500/15 text-violet-300 text-[10px] font-bold hover:bg-violet-500/25"
                  >
                    توليد
                  </button>
                </div>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 font-semibold">الباقة</label>
              <select
                value={form.plan}
                onChange={e => setForm(f => ({ ...f, plan: e.target.value as NewTenantForm['plan'] }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
              >
                <option value="starter">Starter</option>
                <option value="pro">Pro</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>
            {error && (
              <div className="md:col-span-2 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5 text-red-400 text-sm">
                {error}
              </div>
            )}
            <div className="md:col-span-2 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => { setShowForm(false); setError(null) }}
                className="px-5 py-2 rounded-xl text-white/40 font-semibold text-sm hover:text-white/70 transition-colors"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-violet-500 text-white font-bold text-sm hover:bg-violet-600 transition-all disabled:opacity-50"
              >
                {saving ? 'جاري الإضافة…' : 'إضافة الشركة'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tenants Table */}
      <div className="glass border-gradient overflow-hidden animate-fade-up">
        {loading ? (
          <div className="py-16 text-center text-white/30 text-sm font-semibold">جاري التحميل…</div>
        ) : tenants.length === 0 ? (
          <div className="py-16 text-center">
            <Buildings size={40} className="mx-auto text-white/10 mb-3" />
            <p className="text-white/30 text-sm font-semibold">لا توجد شركات بعد</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr className="border-b border-white/[0.06]">
                  {['الشركة', 'الباقة', 'الموظفون', 'الحالة', 'رابط الدخول', 'إجراءات'].map(h => (
                    <th key={h} className="px-5 py-3 text-right text-xs text-white/30 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {tenants.map(t => {
                  const isOwn = t.slug === ownCompany
                  return (
                    <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="px-5 py-4">
                        <p className="font-bold text-sm text-white/80">{t.name}</p>
                        <p className="text-xs text-white/30 font-mono">{t.slug}</p>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`text-xs font-bold px-2 py-1 rounded-lg ${planBadge(t.plan)}`}>
                          {t.plan}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-sm text-white/50 font-semibold whitespace-nowrap">
                        {t.employeeCount} موظف
                        <span className="block text-[11px] text-white/25 font-normal">{t.userCount} حساب</span>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`text-xs font-bold px-2 py-1 rounded-lg ${
                          t.status === 'ACTIVE'
                            ? 'bg-emerald-500/10 text-emerald-400'
                            : 'bg-red-500/10 text-red-400'
                        }`}>
                          {t.status === 'ACTIVE' ? 'نشط' : 'موقوف'}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => copyText(`link:${t.slug}`, loginLinkFor(t.slug))}
                            title="نسخ رابط الدخول"
                            className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-white/5 text-white/50 hover:text-white/80 hover:bg-white/10 transition-all"
                          >
                            {copied === `link:${t.slug}` ? <Check size={13} weight="bold" /> : <Copy size={13} />}
                            {copied === `link:${t.slug}` ? 'تم النسخ' : 'نسخ'}
                          </button>
                          <a
                            href={loginLinkFor(t.slug)}
                            target="_blank"
                            rel="noreferrer"
                            title="فتح صفحة الدخول"
                            className="p-1.5 rounded-lg bg-white/5 text-white/40 hover:text-white/80 hover:bg-white/10 transition-all"
                          >
                            <ArrowSquareOut size={13} />
                          </a>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => toggleStatus(t)}
                            disabled={isOwn || busyId === t.id}
                            title={isOwn ? 'لا يمكن إيقاف الشركة التي تحتوي حساب المنصة' : (t.status === 'ACTIVE' ? 'إيقاف الشركة' : 'تفعيل الشركة')}
                            className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                              t.status === 'ACTIVE'
                                ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20'
                                : 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                            }`}
                          >
                            {t.status === 'ACTIVE'
                              ? <><PauseCircle size={14} /> {busyId === t.id ? 'جارٍ…' : 'إيقاف'}</>
                              : <><PlayCircle size={14} /> {busyId === t.id ? 'جارٍ…' : 'تفعيل'}</>
                            }
                          </button>
                          <button
                            onClick={() => openDelete(t)}
                            disabled={isOwn}
                            title={isOwn ? 'لا يمكن حذف الشركة التي تحتوي حساب المنصة' : 'حذف الشركة نهائياً'}
                            className="p-1.5 rounded-lg bg-white/5 text-white/35 hover:text-red-400 hover:bg-red-500/10 transition-all disabled:opacity-25 disabled:cursor-not-allowed"
                          >
                            <Trash size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete confirmation */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={closeDelete}
        >
          <div
            className="glass border-gradient p-6 w-full max-w-md animate-fade-up"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center flex-shrink-0">
                <WarningCircle size={22} weight="fill" className="text-red-400" />
              </div>
              <div>
                <h3 className="font-black text-white">حذف الشركة نهائياً</h3>
                <p className="text-xs text-white/40 mt-1 leading-relaxed">
                  سيتم حذف <span className="text-white/70 font-bold">{deleteTarget.name}</span> وكل
                  موظفيها وطلباتها ومستنداتها. لا يمكن التراجع عن هذا الإجراء.
                </p>
              </div>
            </div>

            <form onSubmit={deleteTenant} className="space-y-3">
              <div>
                <label className="text-xs text-white/40 font-semibold block mb-1">
                  للتأكيد اكتب الرابط المختصر: <span className="font-mono text-red-400">{deleteTarget.slug}</span>
                </label>
                <input
                  required
                  value={deleteConfirm}
                  onChange={e => setDeleteConfirm(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-red-500/50 font-mono"
                  dir="ltr"
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={closeDelete}
                  className="px-5 py-2 rounded-xl text-white/40 font-semibold text-sm hover:text-white/70 transition-colors"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={deleting || deleteConfirm.trim() !== deleteTarget.slug}
                  className="px-5 py-2 rounded-xl bg-red-500 text-white font-bold text-sm hover:bg-red-600 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {deleting ? 'جارٍ الحذف…' : 'حذف نهائي'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

import { useMemo, useRef, useState } from 'react'
import {
  MagnifyingGlass, Plus, PencilSimple, Trash, X, FloppyDisk,
  WarningCircle, ArrowCounterClockwise, UploadSimple, Copy,
  DownloadSimple, LockKey, CheckCircle, Eye,
} from '@phosphor-icons/react'
import { useEmployeesStore, type ImportRow, type ImportCredential } from '@/store/employeesStore'
import type { NewEmployee } from '@/store/employeesStore'
import { useAuthStore } from '@/store/authStore'
import { useOrganizationStore } from '@/store/organizationStore'
import type { StaffRole } from '@/types'
import { formatDate } from '@/lib/format'

/* ─── helpers ─────────────────────────────────────────────────── */

const gradients = [
  'from-violet-500 to-purple-700',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-cyan-500 to-blue-600',
  'from-pink-500 to-rose-600',
]

const roleLabel: Record<StaffRole, string> = {
  employee: 'موظف',
  manager: 'مدير',
  admin: 'موارد بشرية',
}

const LOCATIONS = ['الرياض - المقر الرئيسي', 'جدة - فرع الغربية', 'الدمام - فرع الشرقية']

function copyText(text: string) {
  navigator.clipboard.writeText(text).catch(() => undefined)
}

/* ─── shared Modal ─────────────────────────────────────────────── */
function Modal({
  open, title, wide = false, onClose, children, footer,
}: {
  open: boolean
  title: string
  wide?: boolean
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 sm:p-6 overflow-y-auto animate-fade-in">
      <div onClick={onClose} className="fixed inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} />
      <div
        className="relative w-full rounded-3xl border border-white/[0.08] shadow-2xl my-auto animate-fade-up"
        style={{ maxWidth: wide ? 760 : 520, background: 'var(--popover)' }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
          <h3 className="font-black text-white">{title}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] flex items-center justify-center text-white/40 hover:text-white/80 transition-all" aria-label="إغلاق">
            <X size={15} weight="bold" />
          </button>
        </div>
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">{children}</div>
        {footer && (
          <div className="flex items-center gap-2 px-5 py-4 border-t border-white/[0.06]">{footer}</div>
        )}
      </div>
    </div>
  )
}

/* ─── field wrapper ───────────────────────────────────────────── */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-black text-white/40 uppercase tracking-wider mb-1.5">{label}</label>
      {children}
    </div>
  )
}

/* ─── employee form ─────────────────────────────────────────────── */
interface EmployeeForm {
  name: string
  email: string
  employeeNumber: string
  department: string
  position: string
  location: string
  nationality: string
  hireDate: string
  monthlySalary: number
  managerId: string
  role: StaffRole
  status: 'active' | 'inactive'
}

const emptyForm = (): EmployeeForm => ({
  name: '',
  email: '',
  employeeNumber: '',
  department: '',
  position: '',
  location: LOCATIONS[0],
  nationality: 'سعودي',
  hireDate: new Date().toISOString().slice(0, 10),
  monthlySalary: 0,
  managerId: '',
  role: 'employee',
  status: 'active',
})

function EmployeeEditor({
  open, initial, managers, existingEmails, onClose, onSubmit,
}: {
  open: boolean
  initial: { id: string; form: EmployeeForm } | null
  managers: { id: string; name: string }[]
  existingEmails: string[]
  onClose: () => void
  onSubmit: (form: EmployeeForm) => void
}) {
  const departments = useOrganizationStore(state => state.departments)
  const positions   = useOrganizationStore(state => state.positions)
  const [form, setForm] = useState<EmployeeForm>(initial?.form ?? emptyForm())
  const [error, setError] = useState('')

  const set = <K extends keyof EmployeeForm>(key: K, value: EmployeeForm[K]) =>
    setForm(f => ({ ...f, [key]: value }))

  const submit = () => {
    if (!form.name.trim())     { setError('اسم الموظف مطلوب'); return }
    const email = form.email.trim().toLowerCase()
    if (!email)                { setError('البريد الإلكتروني مطلوب'); return }
    if (existingEmails.includes(email)) { setError('هذا البريد مستخدم بالفعل'); return }
    if (!form.department || !departments.includes(form.department)) { setError('اختر قسماً من القائمة'); return }
    if (!form.position   || !positions.includes(form.position))     { setError('اختر مسمى وظيفياً'); return }
    if (!Number.isFinite(form.monthlySalary) || form.monthlySalary <= 0) { setError('الراتب يجب أن يكون أكبر من صفر'); return }
    onSubmit({ ...form, name: form.name.trim(), email, employeeNumber: form.employeeNumber.trim() })
  }

  return (
    <Modal
      open={open}
      title={initial ? 'تعديل بيانات الموظف' : 'إضافة موظف جديد'}
      onClose={onClose}
      footer={
        <>
          <button onClick={submit} className="btn-primary flex-1 justify-center">
            <FloppyDisk size={16} weight="duotone" /> {initial ? 'حفظ التعديلات' : 'إضافة الموظف'}
          </button>
          <button onClick={onClose} className="btn-outline justify-center">إلغاء</button>
        </>
      }
    >
      <Field label="الاسم الكامل">
        <input value={form.name} onChange={e => { set('name', e.target.value); setError('') }} className="input" placeholder="أحمد محمد علي" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="البريد الإلكتروني">
          <input value={form.email} onChange={e => { set('email', e.target.value); setError('') }} className="input" dir="ltr" placeholder="name@hr.com" />
        </Field>
        <Field label="الرقم الوظيفي">
          <input value={form.employeeNumber} onChange={e => set('employeeNumber', e.target.value)} className="input" dir="ltr" placeholder="EMP-1234" />
        </Field>
      </div>

      {error && <p className="text-[11px] text-red-400 font-semibold -mt-1">{error}</p>}

      <div className="grid grid-cols-2 gap-3">
        <Field label="القسم">
          <select value={form.department} onChange={e => set('department', e.target.value)} className="input">
            <option value="">اختر القسم...</option>
            {departments.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </Field>
        <Field label="المسمى الوظيفي">
          <select value={form.position} onChange={e => set('position', e.target.value)} className="input">
            <option value="">اختر المسمى...</option>
            {positions.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="الموقع">
          <select value={form.location} onChange={e => set('location', e.target.value)} className="input">
            {LOCATIONS.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </Field>
        <Field label="الجنسية">
          <input value={form.nationality} onChange={e => set('nationality', e.target.value)} className="input" />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="تاريخ التعيين">
          <input type="date" value={form.hireDate} onChange={e => set('hireDate', e.target.value)} className="input" />
        </Field>
        <Field label="الراتب الشهري">
          <input type="number" min="1" value={form.monthlySalary || ''} onChange={e => set('monthlySalary', Number(e.target.value))} className="input" placeholder="بالريال" />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="المدير المباشر">
          <select value={form.managerId} onChange={e => set('managerId', e.target.value)} className="input">
            <option value="">— بدون مدير —</option>
            {managers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="الدور">
          <select value={form.role} onChange={e => set('role', e.target.value as StaffRole)} className="input">
            <option value="employee">موظف</option>
            <option value="manager">مدير</option>
            <option value="admin">موارد بشرية</option>
          </select>
        </Field>
      </div>

      <Field label="الحالة">
        <select value={form.status} onChange={e => set('status', e.target.value as 'active' | 'inactive')} className="input">
          <option value="active">نشط</option>
          <option value="inactive">غير نشط</option>
        </select>
      </Field>
    </Modal>
  )
}

/* ─── credentials result modal ───────────────────────────────────── */
function CredentialsModal({
  open,
  title,
  creds,
  onClose,
}: {
  open: boolean
  title: string
  creds: ImportCredential[]
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)

  const csvContent = [
    'الاسم,البريد الإلكتروني,الرقم الوظيفي,كلمة المرور المؤقتة',
    ...creds.map(c =>
      `"${c.name}","${c.email}","${c.employeeNumber}","${c.temporaryPassword}"`
    ),
  ].join('\n')

  const downloadCsv = () => {
    const bom = '\uFEFF'
    const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = Object.assign(document.createElement('a'), { href: url, download: 'بيانات-دخول-الموظفين.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }

  const copyAll = () => {
    copyText(csvContent)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Modal
      open={open}
      title={title}
      wide
      onClose={onClose}
      footer={
        <>
          <button onClick={downloadCsv} className="btn-primary flex-1 justify-center gap-2">
            <DownloadSimple size={16} weight="bold" /> تحميل CSV
          </button>
          <button onClick={copyAll} className="btn-outline justify-center gap-2">
            {copied ? <CheckCircle size={16} className="text-emerald-400" /> : <Copy size={16} />}
            {copied ? 'تم النسخ' : 'نسخ الكل'}
          </button>
          <button onClick={onClose} className="btn-outline justify-center">إغلاق</button>
        </>
      }
    >
      <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3 flex items-start gap-2 mb-1">
        <WarningCircle size={18} weight="duotone" className="text-amber-400 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-amber-300 font-medium leading-relaxed">
          هذه الكلمات المرور تُعرض مرة واحدة فقط. حمّل الملف أو انسخه الآن، لن تظهر مرة أخرى.
          سيُجبَر كل موظف على تغييرها عند أول تسجيل دخول.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/[0.06]">
              {['الاسم', 'البريد', 'الرقم الوظيفي', 'الباسورد المؤقت'].map(h => (
                <th key={h} className="text-right px-4 py-3 text-xs font-black text-white/30 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {creds.map((c, i) => (
              <tr key={i} className="hover:bg-white/[0.02]">
                <td className="px-4 py-3 font-semibold text-white/80">{c.name}</td>
                <td className="px-4 py-3 text-white/40 font-mono text-xs">{c.email}</td>
                <td className="px-4 py-3 text-white/40 font-mono text-xs">{c.employeeNumber}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <code className="bg-white/[0.06] border border-white/[0.08] rounded-lg px-3 py-1 text-xs text-emerald-300 font-mono tracking-wider">
                      {c.temporaryPassword}
                    </code>
                    <button
                      onClick={() => copyText(c.temporaryPassword)}
                      className="text-white/20 hover:text-white/60 transition-colors"
                      title="نسخ"
                    >
                      <Copy size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

/* ─── reset password modal ───────────────────────────────────────── */
function ResetPasswordModal({
  open,
  employeeName,
  onClose,
  onConfirm,
}: {
  open: boolean
  employeeName: string
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <Modal
      open={open}
      title="إعادة تعيين كلمة المرور"
      onClose={onClose}
      footer={
        <>
          <button
            onClick={() => { onConfirm(); onClose() }}
            className="flex-1 justify-center flex items-center gap-2 font-black px-5 py-2.5 rounded-2xl bg-amber-500/15 text-amber-300 border border-amber-500/25 hover:bg-amber-500/25 transition-colors"
          >
            <LockKey size={15} weight="bold" /> إعادة تعيين
          </button>
          <button onClick={onClose} className="btn-outline justify-center">إلغاء</button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <LockKey size={20} weight="duotone" className="text-amber-400 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-white/60 leading-relaxed">
          سيتم توليد كلمة مرور مؤقتة جديدة لـ <strong className="text-white/80">{employeeName}</strong>
          {' '}وإبطال جلساته الحالية. ستظهر لك الكلمة الجديدة مرة واحدة فقط.
        </p>
      </div>
    </Modal>
  )
}

/* ─── delete confirm ─────────────────────────────────────────────── */
function Confirm({
  open, title, message, confirmLabel, tone = 'danger', onClose, onConfirm,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  tone?: 'danger' | 'neutral'
  onClose: () => void
  onConfirm: () => void
}) {
  const cls = tone === 'danger'
    ? 'bg-red-500/15 text-red-400 border-red-500/25 hover:bg-red-500/25'
    : 'bg-violet-500/15 text-violet-300 border-violet-500/25 hover:bg-violet-500/25'

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button onClick={() => { onConfirm(); onClose() }}
            className={`flex-1 justify-center flex items-center gap-2 font-black px-5 py-2.5 rounded-2xl border transition-colors ${cls}`}>
            <Trash size={15} weight="bold" /> {confirmLabel}
          </button>
          <button onClick={onClose} className="btn-outline justify-center">إلغاء</button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <WarningCircle size={20} weight="duotone" className="text-red-400 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-white/60 leading-relaxed">{message}</p>
      </div>
    </Modal>
  )
}

/* ─── CSV/Excel parser (pure browser, no deps) ───────────────────── */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
  for (const line of lines) {
    if (!line.trim()) continue
    const cells: string[] = []
    let cur = ''
    let inQ = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
        else if (ch === '"') inQ = false
        else cur += ch
      } else {
        if (ch === '"') inQ = true
        else if (ch === ',') { cells.push(cur.trim()); cur = '' }
        else cur += ch
      }
    }
    cells.push(cur.trim())
    rows.push(cells)
  }
  return rows
}

/* ─── Import wizard ──────────────────────────────────────────────── */
const TEMPLATE_HEADERS = ['name', 'email', 'employeeNumber', 'department', 'position', 'location', 'nationality', 'hireDate', 'monthlySalary', 'role']
const TEMPLATE_HEADER_AR = ['الاسم*', 'البريد*', 'الرقم الوظيفي*', 'القسم*', 'المسمى الوظيفي*', 'الموقع', 'الجنسية', 'تاريخ التعيين (YYYY-MM-DD)', 'الراتب الشهري', 'الدور (employee/manager/admin)']

function downloadTemplate() {
  const bom  = '\uFEFF'
  const csv  = bom + TEMPLATE_HEADER_AR.join(',') + '\n' + 'أحمد محمد,ahmed@co.com,EMP-001,تقنية المعلومات,مطور,الرياض,سعودي,2024-01-01,10000,employee'
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url  = URL.createObjectURL(blob)
  const a    = Object.assign(document.createElement('a'), { href: url, download: 'قالب-استيراد-موظفين.csv' })
  a.click()
  URL.revokeObjectURL(url)
}

function ImportWizard({
  open,
  existingEmails,
  onClose,
  onDone,
}: {
  open: boolean
  existingEmails: string[]
  onClose: () => void
  onDone: (creds: ImportCredential[]) => void
}) {
  const { importEmployees } = useEmployeesStore()
  const fileRef = useRef<HTMLInputElement>(null)

  type Step = 'upload' | 'preview' | 'done'
  const [step,    setStep]    = useState<Step>('upload')
  const [rows,    setRows]    = useState<ImportRow[]>([])
  const [errors,  setErrors]  = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [apiErr,  setApiErr]  = useState('')

  const reset = () => { setStep('upload'); setRows([]); setErrors([]); setApiErr('') }

  const handleFile = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = e => {
      const text = e.target?.result as string
      const all  = parseCsv(text)
      if (all.length < 2) { setErrors(['الملف فارغ أو يحتوي على رأس فقط']); setStep('preview'); return }

      /* detect column positions by header name (English or Arabic) */
      const headerRow = all[0].map(h => h.trim().toLowerCase())
      const idx = (en: string, ar: string) => {
        let i = headerRow.indexOf(en)
        if (i === -1) i = headerRow.findIndex(h => h.includes(ar))
        return i
      }
      const col = {
        name:           idx('name',          'الاسم'),
        email:          idx('email',         'البريد'),
        employeeNumber: idx('employeenumber','الرقم'),
        department:     idx('department',    'القسم'),
        position:       idx('position',      'المسمى'),
        location:       idx('location',      'الموقع'),
        nationality:    idx('nationality',   'الجنسية'),
        hireDate:       idx('hiredate',      'تاريخ'),
        monthlySalary:  idx('monthlysalary', 'الراتب'),
        role:           idx('role',          'الدور'),
      }

      const errs: string[] = []
      const parsed: ImportRow[] = []
      const seenEmails = new Set<string>()
      const seenNums   = new Set<string>()

      all.slice(1).forEach((cells, i) => {
        const rowNum = i + 2
        const get = (c: number) => (c >= 0 ? (cells[c] ?? '').trim() : '')

        const name  = get(col.name)
        const email = get(col.email).toLowerCase()
        const num   = get(col.employeeNumber)
        const dept  = get(col.department)
        const pos   = get(col.position)
        const role  = (get(col.role) || 'employee') as 'employee' | 'manager' | 'admin'

        if (!name)  { errs.push(`صف ${rowNum}: الاسم مطلوب`); return }
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errs.push(`صف ${rowNum}: البريد غير صالح (${email})`); return }
        if (!num)   { errs.push(`صف ${rowNum}: الرقم الوظيفي مطلوب`); return }
        if (!dept)  { errs.push(`صف ${rowNum}: القسم مطلوب`); return }
        if (!pos)   { errs.push(`صف ${rowNum}: المسمى الوظيفي مطلوب`); return }
        if (existingEmails.includes(email)) { errs.push(`صف ${rowNum}: البريد ${email} مستخدم بالفعل`); return }
        if (seenEmails.has(email)) { errs.push(`صف ${rowNum}: البريد ${email} مكرر في الملف`); return }
        if (seenNums.has(num))    { errs.push(`صف ${rowNum}: الرقم الوظيفي ${num} مكرر في الملف`); return }
        if (!['employee','manager','admin'].includes(role)) { errs.push(`صف ${rowNum}: الدور "${role}" غير صالح`); return }

        seenEmails.add(email)
        seenNums.add(num)

        const salary = parseFloat(get(col.monthlySalary))
        parsed.push({
          name, email,
          employeeNumber: num,
          department: dept,
          position: pos,
          location:    get(col.location) || undefined,
          nationality: get(col.nationality) || undefined,
          hireDate:    get(col.hireDate) || undefined,
          monthlySalary: isNaN(salary) ? undefined : salary,
          role,
        })
      })

      setErrors(errs)
      setRows(parsed)
      setStep('preview')
    }
    reader.readAsText(file, 'UTF-8')
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    handleFile(e.dataTransfer.files[0])
  }

  const submit = async () => {
    if (!rows.length) return
    setLoading(true)
    setApiErr('')
    try {
      const result = await importEmployees(rows)
      if (result) {
        onDone(result.credentials)
        onClose()
        reset()
      } else {
        setApiErr(useEmployeesStore.getState().error ?? 'فشل الاستيراد')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      open={open}
      title="استيراد موظفين من CSV / Excel"
      wide
      onClose={() => { onClose(); reset() }}
      footer={
        step === 'preview' && rows.length > 0 && errors.length === 0 ? (
          <>
            <button
              onClick={submit}
              disabled={loading}
              className="btn-primary flex-1 justify-center disabled:opacity-50"
            >
              {loading ? 'جاري الاستيراد...' : `استيراد ${rows.length} موظف`}
            </button>
            <button onClick={reset} className="btn-outline justify-center">رجوع</button>
          </>
        ) : step === 'preview' ? (
          <button onClick={reset} className="btn-outline justify-center">رجوع وإصلاح</button>
        ) : undefined
      }
    >
      {/* Upload step */}
      {step === 'upload' && (
        <div className="space-y-4">
          <div className="bg-violet-500/5 border border-violet-500/15 rounded-xl px-4 py-3">
            <p className="text-sm text-white/50 leading-relaxed">
              حمّل ملف <strong className="text-white/70">CSV</strong> يحتوي على بيانات الموظفين.
              سيتم توليد كلمة مرور مؤقتة لكل موظف وإجباره على تغييرها عند أول دخول.
            </p>
          </div>

          {/* dropzone */}
          <div
            onDragOver={e => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileRef.current?.click()}
            className="border-2 border-dashed border-white/[0.12] hover:border-violet-500/40 rounded-2xl p-10 text-center cursor-pointer transition-colors group"
          >
            <UploadSimple size={32} weight="duotone" className="mx-auto text-white/20 group-hover:text-violet-400 transition-colors mb-3" />
            <p className="text-sm font-bold text-white/40 group-hover:text-white/60">
              اسحب ملف CSV هنا أو اضغط للاختيار
            </p>
            <p className="text-xs text-white/20 mt-1">CSV بترميز UTF-8 · حد أقصى 500 موظف</p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={e => handleFile(e.target.files?.[0])}
            />
          </div>

          <div className="flex justify-center">
            <button
              onClick={downloadTemplate}
              className="flex items-center gap-2 text-sm text-violet-400 hover:text-violet-300 font-semibold transition-colors"
            >
              <DownloadSimple size={16} weight="bold" />
              تحميل قالب CSV جاهز
            </button>
          </div>

          <div className="glass border border-white/[0.06] rounded-xl p-4 overflow-x-auto">
            <p className="text-xs text-white/30 font-bold mb-2 uppercase tracking-wider">أعمدة القالب</p>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_HEADERS.map((h, i) => (
                <code key={h} className={`text-[11px] px-2 py-0.5 rounded-lg font-mono ${i < 5 ? 'bg-violet-500/15 text-violet-300' : 'bg-white/[0.06] text-white/35'}`}>
                  {h}{i < 5 ? ' *' : ''}
                </code>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Preview step */}
      {step === 'preview' && (
        <div className="space-y-4">
          {errors.length > 0 && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 space-y-1 max-h-40 overflow-y-auto">
              <p className="text-xs font-black text-red-400 uppercase mb-2">أخطاء يجب إصلاحها ({errors.length})</p>
              {errors.map((e, i) => (
                <p key={i} className="text-xs text-red-300">{e}</p>
              ))}
            </div>
          )}

          {rows.length > 0 && errors.length === 0 && (
            <>
              <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-4 py-2.5">
                <CheckCircle size={16} weight="fill" className="text-emerald-400" />
                <p className="text-sm text-emerald-300 font-semibold">
                  {rows.length} موظف جاهز للاستيراد
                </p>
              </div>

              {apiErr && (
                <div className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5 text-red-400 text-sm">{apiErr}</div>
              )}

              <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.06]">
                      {['الاسم','البريد','الرقم','القسم','المسمى','الدور'].map(h => (
                        <th key={h} className="text-right px-3 py-2.5 font-black text-white/25 uppercase tracking-wide">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {rows.slice(0, 10).map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 text-white/70 font-semibold">{r.name}</td>
                        <td className="px-3 py-2 text-white/40 font-mono">{r.email}</td>
                        <td className="px-3 py-2 text-white/40 font-mono">{r.employeeNumber}</td>
                        <td className="px-3 py-2 text-white/50">{r.department}</td>
                        <td className="px-3 py-2 text-white/50">{r.position}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-lg font-bold ${
                            r.role === 'admin' ? 'bg-cyan-500/10 text-cyan-300' :
                            r.role === 'manager' ? 'bg-amber-500/10 text-amber-300' :
                            'bg-violet-500/10 text-violet-300'
                          }`}>{roleLabel[r.role ?? 'employee']}</span>
                        </td>
                      </tr>
                    ))}
                    {rows.length > 10 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-2 text-center text-white/25 font-semibold">
                          + {rows.length - 10} موظفين آخرين...
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}

/* ─── single-employee password display ──────────────────────────── */
function TempPasswordModal({
  open,
  name,
  password,
  onClose,
}: {
  open: boolean
  name: string
  password: string
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Modal open={open} title="كلمة المرور المؤقتة" onClose={onClose}
      footer={<button onClick={onClose} className="btn-primary w-full justify-center">فهمت — أغلق</button>}
    >
      <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3 flex items-start gap-2 mb-3">
        <WarningCircle size={18} weight="duotone" className="text-amber-400 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-amber-300 font-medium leading-relaxed">
          هذه الكلمة ستُعرض مرة واحدة فقط. سيُجبر <strong>{name}</strong> على تغييرها أول دخول.
        </p>
      </div>
      <div className="flex items-center gap-3 glass border border-white/[0.08] rounded-2xl px-5 py-4">
        <Eye size={20} weight="duotone" className="text-violet-400 flex-shrink-0" />
        <code className="flex-1 text-lg font-mono font-black text-emerald-300 tracking-widest">{password}</code>
        <button
          onClick={() => { copyText(password); setCopied(true); setTimeout(() => setCopied(false), 2000) }}
          className="text-white/30 hover:text-white/70 transition-colors"
          title="نسخ"
        >
          {copied ? <CheckCircle size={18} className="text-emerald-400" /> : <Copy size={18} />}
        </button>
      </div>
    </Modal>
  )
}

/* ─── main page ─────────────────────────────────────────────────── */

export default function Employees() {
  const { employees, addEmployee, updateEmployee, removeEmployee, toggleStatus, reset, resetPassword } = useEmployeesStore()
  const selfId = useAuthStore(state => state.user?.employeeId ?? state.user?.id)

  const [search,  setSearch]  = useState('')
  const [notice,  setNotice]  = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [editor,  setEditor]  = useState<{ open: boolean; target: string | null } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; tone?: 'danger' | 'neutral'; run: () => void } | null>(null)

  /* password modals */
  const [tempPass,   setTempPass]   = useState<{ name: string; password: string } | null>(null)
  const [resetTarget, setResetTarget] = useState<{ id: string; name: string } | null>(null)
  const [importOpen,  setImportOpen]  = useState(false)
  const [importCreds, setImportCreds] = useState<ImportCredential[]>([])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return employees
    return employees.filter(e =>
      e.name.toLowerCase().includes(term) ||
      e.email.toLowerCase().includes(term) ||
      e.department.toLowerCase().includes(term) ||
      e.employeeNumber.toLowerCase().includes(term),
    )
  }, [search, employees])

  const managers = useMemo(
    () => employees.filter(e => e.role === 'manager' || e.role === 'admin').map(e => ({ id: e.id, name: e.name })),
    [employees],
  )

  const targetEmployee = editor?.target ? employees.find(e => e.id === editor.target) ?? null : null

  const initial = targetEmployee ? {
    id: targetEmployee.id,
    form: {
      name:           targetEmployee.name,
      email:          targetEmployee.email,
      employeeNumber: targetEmployee.employeeNumber,
      department:     targetEmployee.department,
      position:       targetEmployee.position,
      location:       targetEmployee.location,
      nationality:    targetEmployee.nationality,
      hireDate:       targetEmployee.hireDate,
      monthlySalary:  targetEmployee.monthlySalary ?? 0,
      managerId:      targetEmployee.managerId ?? '',
      role:           targetEmployee.role,
      status:         targetEmployee.status,
    } as EmployeeForm,
  } : null

  const submitEmployee = async (form: EmployeeForm) => {
    const payload: NewEmployee = {
      name: form.name, email: form.email,
      employeeNumber: form.employeeNumber || `EMP-${Math.floor(1000 + Math.random() * 9000)}`,
      department: form.department, position: form.position,
      location: form.location, nationality: form.nationality,
      hireDate: form.hireDate, monthlySalary: form.monthlySalary,
      managerId: form.managerId || null,
      role: form.role, status: form.status,
    }
    if (editor?.target) {
      await updateEmployee(editor.target, payload)
      setNotice({ type: 'ok', text: `تم تحديث بيانات ${form.name}.` })
    } else {
      const result = await addEmployee(payload)
      if (result?.temporaryPassword) {
        setTempPass({ name: form.name, password: result.temporaryPassword })
        setNotice({ type: 'ok', text: `تم إنشاء حساب ${form.name}. سلّمه كلمة المرور المؤقتة.` })
      } else if (!result) {
        setNotice({ type: 'err', text: useEmployeesStore.getState().error ?? 'تعذّر إضافة الموظف' })
      }
    }
    setEditor(null)
  }

  const doResetPassword = async () => {
    if (!resetTarget) return
    const pw = await resetPassword(resetTarget.id)
    if (pw) {
      setTempPass({ name: resetTarget.name, password: pw })
      setNotice({ type: 'ok', text: `تم إعادة تعيين كلمة مرور ${resetTarget.name}.` })
    } else {
      setNotice({ type: 'err', text: useEmployeesStore.getState().error ?? 'تعذّر إعادة تعيين كلمة المرور' })
    }
    setResetTarget(null)
  }

  return (
    <div className="space-y-5 animate-fade-up">

      {/* Top bar */}
      <div className="flex gap-2 items-center flex-wrap">
        <div className="flex-1 min-w-48 flex items-center gap-2 glass border border-white/[0.08] rounded-xl px-4 py-2.5">
          <MagnifyingGlass size={15} weight="regular" className="text-white/30 flex-shrink-0" />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الرقم الوظيفي أو القسم..."
            className="flex-1 bg-transparent text-sm text-white/60 placeholder-white/20 outline-none"
          />
        </div>
        <button
          onClick={() => setConfirm({ title: 'استعادة قائمة الموظفين', message: 'سيتم إعادة تحميل الموظفين من الخادم.', label: 'تحديث', tone: 'neutral', run: reset })}
          className="btn-outline text-sm flex-shrink-0"
        >
          <ArrowCounterClockwise size={14} weight="bold" /> تحديث
        </button>
        <button onClick={() => setImportOpen(true)} className="btn-outline text-sm flex-shrink-0">
          <UploadSimple size={15} weight="bold" /> استيراد CSV
        </button>
        <button onClick={() => setEditor({ open: true, target: null })} className="btn-primary text-sm flex-shrink-0">
          <Plus size={15} weight="bold" /> إضافة موظف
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
          <span className="flex-1">{notice.text}</span>
          <button onClick={() => setNotice(null)} className="text-white/30 hover:text-white/70 transition-colors">
            <X size={15} weight="bold" />
          </button>
        </div>
      )}

      <p className="text-xs text-white/30 font-semibold">
        <span className="text-violet-400 font-black">{filtered.length}</span> موظف
        {' '}· <span className="text-white/50">{employees.filter(e => e.status === 'active').length}</span> نشط
      </p>

      {/* Table */}
      <div className="glass border-gradient overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead>
              <tr className="border-b border-white/[0.06]">
                {['الموظف', 'الرقم الوظيفي', 'القسم', 'تاريخ التعيين', 'الدور', 'الحالة', ''].map((h, i) => (
                  <th key={i} className="text-right px-5 py-3.5 text-xs font-black text-white/25 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {filtered.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-14 text-white/20 font-semibold">لا توجد نتائج</td></tr>
              ) : filtered.map((emp, i) => (
                <tr key={emp.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${gradients[i % gradients.length]} flex items-center justify-center font-black text-white text-sm shadow-lg`}>
                        {emp.name.charAt(0)}
                      </div>
                      <div>
                        <p className="font-bold text-white/80">{emp.name}</p>
                        <p className="text-xs text-white/30">{emp.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-white/45 font-mono text-xs">{emp.employeeNumber}</td>
                  <td className="px-5 py-4 text-white/45 font-medium">
                    <p>{emp.department}</p>
                    <p className="text-[10px] text-white/25">{emp.position}</p>
                  </td>
                  <td className="px-5 py-4 text-white/30 text-xs whitespace-nowrap">{formatDate(emp.hireDate)}</td>
                  <td className="px-5 py-4">
                    <span className={`text-xs font-black px-2.5 py-1 rounded-xl border ${
                      emp.role === 'admin'   ? 'bg-cyan-500/10   text-cyan-300   border-cyan-500/20'   :
                      emp.role === 'manager' ? 'bg-amber-500/10  text-amber-300  border-amber-500/20'  :
                                              'bg-violet-500/10 text-violet-300 border-violet-500/20'
                    }`}>
                      {roleLabel[emp.role]}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <button
                      onClick={() => toggleStatus(emp.id)}
                      title={emp.status === 'active' ? 'اضغط للتعطيل' : 'اضغط للتفعيل'}
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-xl border transition-colors ${
                        emp.status === 'active'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20'
                          : 'bg-white/[0.05] text-white/25 border-white/[0.08] hover:bg-white/[0.1]'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${emp.status === 'active' ? 'bg-emerald-400' : 'bg-white/20'}`} />
                      {emp.status === 'active' ? 'نشط' : 'غير نشط'}
                    </button>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex gap-1">
                      <button
                        onClick={() => setEditor({ open: true, target: emp.id })}
                        className="w-8 h-8 rounded-xl bg-white/[0.03] hover:bg-violet-500/15 flex items-center justify-center text-white/25 hover:text-violet-300 transition-all"
                        title="تعديل"
                      >
                        <PencilSimple size={14} weight="bold" />
                      </button>
                      {emp.id !== selfId && (
                      <button
                        onClick={() => setResetTarget({ id: emp.id, name: emp.name })}
                        className="w-8 h-8 rounded-xl bg-white/[0.03] hover:bg-amber-500/15 flex items-center justify-center text-white/25 hover:text-amber-300 transition-all"
                        title="إعادة تعيين كلمة المرور"
                      >
                        <LockKey size={14} weight="bold" />
                      </button>
                      )}
                      {emp.id !== selfId && (
                      <button
                        onClick={() => setConfirm({
                          title: 'حذف الموظف',
                          message: `سيتم حذف «${emp.name}» نهائياً. الطلبات السابقة لن تتأثر.`,
                          label: 'حذف الموظف',
                          run: () => removeEmployee(emp.id),
                        })}
                        className="w-8 h-8 rounded-xl bg-white/[0.03] hover:bg-red-500/15 flex items-center justify-center text-white/25 hover:text-red-400 transition-all"
                        title="حذف"
                      >
                        <Trash size={14} weight="bold" />
                      </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {editor?.open && (
        <EmployeeEditor
          key={editor.target ?? 'new'}
          open
          initial={initial}
          managers={managers}
          existingEmails={employees.filter(e => e.id !== editor.target).map(e => e.email.toLowerCase())}
          onClose={() => setEditor(null)}
          onSubmit={submitEmployee}
        />
      )}

      <ImportWizard
        open={importOpen}
        existingEmails={employees.map(e => e.email.toLowerCase())}
        onClose={() => setImportOpen(false)}
        onDone={creds => setImportCreds(creds)}
      />

      <CredentialsModal
        open={importCreds.length > 0}
        title={`تم استيراد ${importCreds.length} موظف — احفظ بيانات الدخول`}
        creds={importCreds}
        onClose={() => setImportCreds([])}
      />

      {resetTarget && (
        <ResetPasswordModal
          open
          employeeName={resetTarget.name}
          onClose={() => setResetTarget(null)}
          onConfirm={doResetPassword}
        />
      )}

      {tempPass && (
        <TempPasswordModal
          open
          name={tempPass.name}
          password={tempPass.password}
          onClose={() => setTempPass(null)}
        />
      )}

      <Confirm
        open={!!confirm}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.label ?? 'تأكيد'}
        tone={confirm?.tone}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm?.run()}
      />
    </div>
  )
}

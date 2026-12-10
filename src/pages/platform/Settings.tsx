import { useCallback, useEffect, useState } from 'react'
import {
  LockKey, Pulse, ArrowClockwise, CheckCircle, WarningCircle,
  SpinnerGap, UserCircle, Plugs,
} from '@phosphor-icons/react'
import { apiGet, apiPost, API_BASE, getRefreshToken } from '@/lib/api'
import { useAuthStore } from '@/store/authStore'

interface Health {
  status: string
  uptime: number
  timestamp: string
}

type Notice = { type: 'ok' | 'err'; text: string } | null

const formatUptime = (seconds: number) => {
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3_600)
  const minutes = Math.floor((seconds % 3_600) / 60)
  if (days) return `${days} يوم ${hours} ساعة`
  if (hours) return `${hours} ساعة ${minutes} دقيقة`
  return `${minutes} دقيقة`
}

const formatTime = (value: string) =>
  new Date(value).toLocaleString('ar-SA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

export default function PlatformSettings() {
  const user = useAuthStore(state => state.user)
  const [health, setHealth] = useState<Health | null>(null)
  const [healthState, setHealthState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [healthAt, setHealthAt] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [passwordNotice, setPasswordNotice] = useState<Notice>(null)

  const checkHealth = useCallback(async () => {
    setHealthState('loading')
    try {
      const data = await apiGet<Health>('/health')
      setHealth(data)
      setHealthState('ok')
      setHealthAt(new Date().toISOString())
    } catch {
      setHealth(null)
      setHealthState('error')
      setHealthAt(new Date().toISOString())
    }
  }, [])

  useEffect(() => {
    void checkHealth()
  }, [checkHealth])

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordNotice(null)

    if (newPassword.length < 8) {
      setPasswordNotice({ type: 'err', text: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل' })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ type: 'err', text: 'تأكيد كلمة المرور لا يطابق الكلمة الجديدة' })
      return
    }
    if (newPassword === currentPassword) {
      setPasswordNotice({ type: 'err', text: 'كلمة المرور الجديدة يجب أن تختلف عن الحالية' })
      return
    }

    setSaving(true)
    try {
      await apiPost('/auth/change-password', {
        currentPassword,
        newPassword,
        refreshToken: getRefreshToken() ?? undefined,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordNotice({
        type: 'ok',
        text: 'تم تغيير كلمة المرور. استخدم الكلمة الجديدة في تسجيل الدخول القادم.',
      })
    } catch (error) {
      setPasswordNotice({
        type: 'err',
        text: error instanceof Error ? error.message : 'تعذّر تغيير كلمة المرور',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Platform account */}
      <div className="glass border-gradient p-6">
        <div className="flex items-center gap-2 mb-5">
          <UserCircle size={20} weight="duotone" className="text-violet-300" />
          <h3 className="font-black text-white">حساب المنصة</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-white/35 font-semibold mb-1">الاسم</p>
            <p className="text-sm font-bold text-white/80">{user?.name ?? '—'}</p>
          </div>
          <div>
            <p className="text-xs text-white/35 font-semibold mb-1">البريد الإلكتروني</p>
            <p className="text-sm font-bold text-white/80 font-mono" dir="ltr">{user?.email ?? '—'}</p>
          </div>
          <div>
            <p className="text-xs text-white/35 font-semibold mb-1">الدور</p>
            <p className="text-sm font-bold text-white/80">مسؤول المنصة</p>
          </div>
          <div>
            <p className="text-xs text-white/35 font-semibold mb-1">الشركة المرتبطة بالحساب</p>
            <p className="text-sm font-bold text-white/80">{user?.companyName ?? '—'}</p>
          </div>
        </div>
      </div>

      {/* Change password */}
      <div className="glass border-gradient p-6">
        <div className="flex items-center gap-2 mb-1">
          <LockKey size={20} weight="duotone" className="text-amber-300" />
          <h3 className="font-black text-white">تغيير كلمة المرور</h3>
        </div>
        <p className="text-xs text-white/35 mb-5">
          بعد التغيير تُلغى الجلسات الأخرى لهذا الحساب، وستحتاج للدخول بالكلمة الجديدة عند انتهاء الجلسة الحالية.
        </p>

        <form onSubmit={changePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="text-xs text-white/40 font-semibold">كلمة المرور الحالية</label>
            <input
              required
              type="password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
              dir="ltr"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-white/40 font-semibold">الكلمة الجديدة</label>
            <input
              required
              type="password"
              minLength={8}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
              dir="ltr"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-white/40 font-semibold">تأكيد الكلمة الجديدة</label>
            <input
              required
              type="password"
              minLength={8}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-violet-500/50"
              dir="ltr"
            />
          </div>

          {passwordNotice && (
            <div className={`sm:col-span-3 flex items-start gap-2 rounded-xl px-4 py-2.5 text-sm border ${
              passwordNotice.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-red-500/10 border-red-500/20 text-red-400'
            }`}>
              {passwordNotice.type === 'ok'
                ? <CheckCircle size={16} weight="fill" className="flex-shrink-0 mt-0.5" />
                : <WarningCircle size={16} weight="fill" className="flex-shrink-0 mt-0.5" />}
              {passwordNotice.text}
            </div>
          )}

          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2 rounded-xl bg-violet-500 text-white font-bold text-sm hover:bg-violet-600 transition-all disabled:opacity-50"
            >
              {saving && <SpinnerGap size={15} className="animate-spin" />}
              حفظ كلمة المرور
            </button>
          </div>
        </form>
      </div>

      {/* System status */}
      <div className="glass border-gradient p-6">
        <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
          <div className="flex items-center gap-2">
            <Pulse size={20} weight="duotone" className="text-emerald-300" />
            <h3 className="font-black text-white">حالة النظام</h3>
          </div>
          <button
            onClick={() => { void checkHealth() }}
            disabled={healthState === 'loading'}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 text-white/50 text-xs font-bold hover:bg-white/10 hover:text-white/80 transition-all disabled:opacity-50"
          >
            <ArrowClockwise size={14} className={healthState === 'loading' ? 'animate-spin' : ''} />
            إعادة الفحص
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
            <p className="text-xs text-white/35 font-semibold mb-2">الخادم</p>
            {healthState === 'loading' ? (
              <p className="text-sm font-bold text-white/50 flex items-center gap-2">
                <SpinnerGap size={14} className="animate-spin" /> جارٍ الفحص…
              </p>
            ) : healthState === 'ok' ? (
              <p className="text-sm font-black text-emerald-400 flex items-center gap-2">
                <CheckCircle size={16} weight="fill" /> متصل
              </p>
            ) : (
              <p className="text-sm font-black text-red-400 flex items-center gap-2">
                <WarningCircle size={16} weight="fill" /> تعذّر الاتصال
              </p>
            )}
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
            <p className="text-xs text-white/35 font-semibold mb-2">مدة التشغيل</p>
            <p className="text-sm font-bold text-white/80">
              {health ? formatUptime(health.uptime) : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
            <p className="text-xs text-white/35 font-semibold mb-2">آخر فحص</p>
            <p className="text-sm font-bold text-white/80">
              {healthAt ? formatTime(healthAt) : '—'}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 text-xs text-white/30">
          <Plugs size={14} />
          <span>عنوان الـ API:</span>
          <span className="font-mono" dir="ltr">{API_BASE}</span>
        </div>
      </div>
    </div>
  )
}

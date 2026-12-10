import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LockKey, Eye, EyeSlash, SpinnerGap, CheckCircle } from '@phosphor-icons/react'
import { useAuthStore } from '@/store/authStore'
import { apiPost, getRefreshToken } from '@/lib/api'
import { bootstrapSession, resetSessionBootstrap } from '@/lib/bootstrap'

export default function ForceChangePage() {
  const { user, setUser } = useAuthStore()
  const navigate = useNavigate()
  const forced = Boolean(user?.mustChangePassword)

  const [current,  setCurrent]  = useState('')
  const [next,     setNext]     = useState('')
  const [confirm,  setConfirm]  = useState('')
  const [showCur,  setShowCur]  = useState(false)
  const [showNext, setShowNext] = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (next.length < 8) { setError('كلمة المرور يجب أن تكون 8 أحرف على الأقل'); return }
    if (next !== confirm) { setError('كلمة المرور وتأكيدها غير متطابقين'); return }
    if (next === current) { setError('كلمة المرور الجديدة يجب أن تختلف عن المؤقتة'); return }

    setLoading(true)
    try {
      await apiPost('/auth/change-password', {
        currentPassword: current,
        newPassword: next,
        refreshToken: getRefreshToken() ?? undefined,
      })
      /* Clear the flag on the cached user object so the app unblocks. */
      if (user?.mustChangePassword) {
        setUser({ ...user, mustChangePassword: false })
        resetSessionBootstrap()
        await bootstrapSession(true)
      }
      navigate('/app', { replace: true })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حدث خطأ، حاول مرة أخرى')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-base)' }}
      className="animate-fade-up"
    >
      <div className="mesh-bg" />
      <div
        className="glass border-gradient relative"
        style={{ width: '100%', maxWidth: 420, margin: '0 16px', borderRadius: 24, padding: 32, zIndex: 10 }}
      >
        {/* Icon */}
        <div className="flex justify-center mb-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 flex items-center justify-center">
            <LockKey size={28} weight="duotone" className="text-amber-400" />
          </div>
        </div>

        <h2 className="text-xl font-black text-white text-center mb-1">تغيير كلمة المرور</h2>
        <p className="text-sm text-white/40 text-center mb-6 leading-relaxed">
          {forced
            ? 'كلمة المرور الحالية مؤقتة. اختر كلمة مرور خاصة بك قبل المتابعة.'
            : 'أدخل كلمة المرور الحالية ثم اختر كلمة مرور جديدة لحسابك.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Current (temp) password */}
          <div>
            <label className="block text-xs font-black text-white/40 uppercase tracking-wider mb-2">
              {forced ? 'كلمة المرور المؤقتة' : 'كلمة المرور الحالية'}
            </label>
            <div className="relative">
              <input
                type={showCur ? 'text' : 'password'}
                value={current}
                onChange={e => setCurrent(e.target.value)}
                required
                className="input pr-11"
                placeholder={forced ? 'أدخل الكلمة المؤقتة' : 'أدخل كلمة المرور الحالية'}
                dir="ltr"
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowCur(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                tabIndex={-1}
              >
                {showCur ? <EyeSlash size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* New password */}
          <div>
            <label className="block text-xs font-black text-white/40 uppercase tracking-wider mb-2">
              كلمة المرور الجديدة
            </label>
            <div className="relative">
              <input
                type={showNext ? 'text' : 'password'}
                value={next}
                onChange={e => setNext(e.target.value)}
                required
                minLength={8}
                className="input pr-11"
                placeholder="8 أحرف على الأقل"
                dir="ltr"
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowNext(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                tabIndex={-1}
              >
                {showNext ? <EyeSlash size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* Confirm */}
          <div>
            <label className="block text-xs font-black text-white/40 uppercase tracking-wider mb-2">
              تأكيد كلمة المرور
            </label>
            <input
              type="password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              required
              minLength={8}
              className={`input ${confirm && confirm !== next ? 'border-red-500/40' : ''}`}
              placeholder="أعد إدخال كلمة المرور"
              dir="ltr"
              autoComplete="new-password"
            />
            {confirm && confirm !== next && (
              <p className="text-[11px] text-red-400 font-semibold mt-1">كلمة المرور غير متطابقة</p>
            )}
            {confirm && confirm === next && next.length >= 8 && (
              <p className="flex items-center gap-1 text-[11px] text-emerald-400 font-semibold mt-1">
                <CheckCircle size={12} weight="fill" /> متطابقة
              </p>
            )}
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5 text-red-400 text-sm font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full justify-center py-3 text-base shadow-2xl shadow-violet-900/50 disabled:opacity-50 mt-2"
          >
            {loading
              ? <><SpinnerGap size={18} weight="bold" className="animate-spin-slow" /> جاري الحفظ...</>
              : 'حفظ كلمة المرور والمتابعة'
            }
          </button>
          {!forced && (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="btn-outline w-full justify-center"
            >
              رجوع
            </button>
          )}
        </form>
      </div>
    </div>
  )
}

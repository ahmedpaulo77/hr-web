import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Buildings, Users, CheckCircle, PauseCircle, Plus, ArrowLeft,
  ArrowClockwise, WarningCircle,
} from '@phosphor-icons/react'
import StatCard from '@/components/ui/StatCard'
import { apiGet } from '@/lib/api'

interface Stats {
  tenantCount: number
  activeCount: number
  suspendedCount: number
  userCount: number
  employeeCount: number
}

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

export default function PlatformDashboard() {
  const navigate = useNavigate()
  const [stats, setStats] = useState<Stats | null>(null)
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [statsData, tenantsData] = await Promise.all([
        apiGet<Stats>('/platform/stats'),
        apiGet<{ tenants: Tenant[] }>('/platform/tenants'),
      ])
      setStats(statsData)
      setTenants(tenantsData.tenants)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المنصة')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const recent = tenants.slice(0, 5)

  return (
    <div className="space-y-6 stagger">
      {error && (
        <div className="flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium border bg-red-500/10 border-red-500/20 text-red-400">
          <WarningCircle size={17} weight="fill" />
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="إجمالي الشركات"    value={stats?.tenantCount   ?? '—'} icon={Buildings}   color="purple" />
        <StatCard title="شركات نشطة"        value={stats?.activeCount   ?? '—'} icon={CheckCircle} color="green"  />
        <StatCard title="شركات موقوفة"      value={stats?.suspendedCount ?? '—'} icon={PauseCircle} color="amber"  />
        <StatCard title="إجمالي الموظفين"   value={stats?.employeeCount ?? '—'} icon={Users}       color="cyan"   />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Quick actions */}
        <div className="glass border-gradient p-6 animate-fade-up xl:col-span-1">
          <h3 className="font-black text-white mb-4">إجراءات سريعة</h3>
          <div className="flex flex-col gap-2.5">
            <button
              onClick={() => navigate('/platform/tenants?action=new')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-500/10 text-violet-300 font-semibold text-sm hover:bg-violet-500/20 transition-all"
            >
              <Plus size={16} weight="bold" />
              إضافة شركة جديدة
            </button>
            <button
              onClick={() => navigate('/platform/tenants')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 text-white/60 font-semibold text-sm hover:bg-white/10 hover:text-white/85 transition-all"
            >
              <Buildings size={16} weight="duotone" />
              إدارة كل الشركات
            </button>
            <button
              onClick={() => void load()}
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 text-white/60 font-semibold text-sm hover:bg-white/10 hover:text-white/85 transition-all disabled:opacity-40"
            >
              <ArrowClockwise size={16} className={loading ? 'animate-spin' : ''} />
              تحديث الأرقام
            </button>
          </div>

          <div className="mt-5 pt-4 border-t border-white/[0.06]">
            <p className="text-xs text-white/35 font-semibold mb-1">حسابات الشركات</p>
            <p className="text-2xl font-black text-white">{stats?.userCount ?? '—'}</p>
            <p className="text-[11px] text-white/25 mt-1">لا يشمل حساب المنصة</p>
          </div>
        </div>

        {/* Recent tenants */}
        <div className="glass border-gradient p-6 animate-fade-up xl:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-black text-white">أحدث الشركات</h3>
            <button
              onClick={() => navigate('/platform/tenants')}
              className="flex items-center gap-1 text-xs font-bold text-violet-300 hover:text-violet-200 transition-colors"
            >
              عرض الكل <ArrowLeft size={13} weight="bold" />
            </button>
          </div>

          {loading && tenants.length === 0 ? (
            <div className="py-10 text-center text-white/30 text-sm font-semibold">جاري التحميل…</div>
          ) : recent.length === 0 ? (
            <div className="py-10 text-center">
              <Buildings size={34} className="mx-auto text-white/10 mb-2" />
              <p className="text-white/30 text-sm font-semibold">لا توجد شركات بعد</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {recent.map(t => (
                <div key={t.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-white/80 truncate">{t.name}</p>
                    <p className="text-[11px] text-white/30 font-mono truncate">{t.slug}</p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[11px] text-white/35 font-semibold">{t.employeeCount} موظف</span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                      t.status === 'ACTIVE'
                        ? 'bg-emerald-500/10 text-emerald-400'
                        : 'bg-red-500/10 text-red-400'
                    }`}>
                      {t.status === 'ACTIVE' ? 'نشط' : 'موقوف'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

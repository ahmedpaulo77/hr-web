import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from '@/components/ui/Sidebar'
import TopBar from '@/components/ui/TopBar'
import { SquaresFour, Buildings, GearSix } from '@phosphor-icons/react'

const navItems = [
  { label: 'لوحة التحكم', path: '/platform',          icon: SquaresFour },
  { label: 'الشركات',     path: '/platform/tenants',   icon: Buildings   },
  { label: 'الإعدادات',   path: '/platform/settings',  icon: GearSix     },
]

const titles: Record<string, { title: string; subtitle: string }> = {
  '/platform':          { title: 'إدارة المنصة',   subtitle: 'لوحة تحكم النظام الكامل' },
  '/platform/tenants':  { title: 'الشركات',        subtitle: 'إدارة جميع شركات النظام' },
  '/platform/settings': { title: 'الإعدادات',      subtitle: 'إعدادات النظام العامة' },
}

export default function PlatformLayout() {
  const location = useLocation()
  const page = titles[location.pathname] ?? { title: 'Platform Admin', subtitle: '' }

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-base)' }}>
      <div className="mesh-bg" />
      <Sidebar navItems={navItems} companyLabel="إدارة المنصة" />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative', zIndex: 10 }}>
        <TopBar title={page.title} subtitle={page.subtitle} simple />
        <main style={{ flex: 1, padding: '24px', overflowY: 'auto', direction: 'rtl' }}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}

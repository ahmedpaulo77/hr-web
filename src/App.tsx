import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from '@/store/authStore'
import { bootstrapSession } from '@/lib/bootstrap'
import ScrollToTop from '@/components/ScrollToTop'
import PageLoader from '@/components/ui/PageLoader'
import BrandTheme from '@/components/ui/BrandTheme'

// Layouts stay eager — they wrap every route.
import LandingLayout from '@/layouts/LandingLayout'
import AuthLayout from '@/layouts/AuthLayout'
import EmployeeLayout from '@/layouts/EmployeeLayout'
import ManagerLayout from '@/layouts/ManagerLayout'
import AdminLayout from '@/layouts/AdminLayout'
import PlatformLayout from '@/layouts/PlatformLayout'

// Website (Landing)
const HomePage = lazy(() => import('@/pages/website/HomePage'))
const FeaturesPage = lazy(() => import('@/pages/website/FeaturesPage'))
const PricingPage = lazy(() => import('@/pages/website/PricingPage'))
const AboutPage = lazy(() => import('@/pages/website/AboutPage'))
const ContactPage = lazy(() => import('@/pages/website/ContactPage'))

// Auth
const LoginPage       = lazy(() => import('@/pages/auth/LoginPage'))
const ForceChangePage = lazy(() => import('@/pages/auth/ForceChangePage'))

// Shared
const RequestDetails = lazy(() => import('@/pages/shared/RequestDetails'))
const NotFound = lazy(() => import('@/pages/NotFound'))

// Employee Pages
const EmployeeDashboard = lazy(() => import('@/pages/employee/Dashboard'))
const MyRequests = lazy(() => import('@/pages/employee/MyRequests'))
const NewRequest = lazy(() => import('@/pages/employee/NewRequest'))
const Dependents = lazy(() => import('@/pages/employee/Dependents'))
const LeaveCenter = lazy(() => import('@/pages/employee/LeaveCenter'))
const EmployeeProfile = lazy(() => import('@/pages/employee/EmployeeProfile'))
const AttendancePage = lazy(() => import('@/pages/shared/AttendancePage'))

// Manager Pages
const ManagerDashboard = lazy(() => import('@/pages/manager/Dashboard'))
const PendingApprovals = lazy(() => import('@/pages/manager/PendingApprovals'))
const TeamRequests = lazy(() => import('@/pages/manager/TeamRequests'))
const ManagerTeamOperations = lazy(() => import('@/pages/manager/TeamOperations'))

// Platform Admin Pages
const PlatformDashboard = lazy(() => import('@/pages/platform/Dashboard'))
const PlatformTenants   = lazy(() => import('@/pages/platform/Tenants'))
const PlatformSettings  = lazy(() => import('@/pages/platform/Settings'))

// Admin Pages
const AdminDashboard = lazy(() => import('@/pages/admin/Dashboard'))
const AdminRequests = lazy(() => import('@/pages/admin/Requests'))
const RequestTypes = lazy(() => import('@/pages/admin/RequestTypes'))
const Employees = lazy(() => import('@/pages/admin/Employees'))
const Reports = lazy(() => import('@/pages/admin/Reports'))
const Settings = lazy(() => import('@/pages/admin/Settings'))
const OrganizationCatalog = lazy(() => import('@/pages/admin/OrganizationCatalog'))

function ProtectedRoute({ children, role }: { children: React.ReactNode; role?: string }) {
  const { user } = useAuthStore()
  if (!user) return <Navigate to="/login" replace />
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />
  if (role && user.role !== role) return <Navigate to="/" replace />
  return <>{children}</>
}

export default function App() {
  const { user } = useAuthStore()

  useEffect(() => {
    if (user) void bootstrapSession()
  }, [user])

  return (
    <>
      <ScrollToTop />
      <BrandTheme />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* ═══ FORCE CHANGE PASSWORD (before any other protected route) ═══ */}
          <Route
            path="/change-password"
            element={
              !user ? <Navigate to="/login" replace /> : <ForceChangePage />
            }
          />

          {/* ═══ PUBLIC WEBSITE ═══ */}
          <Route element={<LandingLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/features" element={<FeaturesPage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/contact" element={<ContactPage />} />
          </Route>

          {/* ═══ AUTH ═══ */}
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>

          {/* ═══ APP REDIRECT ═══ */}
          <Route
            path="/app"
            element={
              !user ? <Navigate to="/login" replace /> :
              user.mustChangePassword ? <Navigate to="/change-password" replace /> :
              user.role === 'platform_admin' ? <Navigate to="/platform" replace /> :
              user.role === 'admin'    ? <Navigate to="/app/admin"    replace /> :
              user.role === 'manager'  ? <Navigate to="/app/manager"  replace /> :
              <Navigate to="/app/employee" replace />
            }
          />

          {/* ═══ EMPLOYEE ═══ */}
          <Route element={<ProtectedRoute role="employee"><EmployeeLayout /></ProtectedRoute>}>
            <Route path="/app/employee"              element={<EmployeeDashboard />} />
            <Route path="/app/employee/requests"     element={<MyRequests />} />
            <Route path="/app/employee/requests/new" element={<NewRequest />} />
            <Route path="/app/employee/requests/new/:type" element={<NewRequest />} />
            <Route path="/app/employee/requests/:id" element={<RequestDetails />} />
            <Route path="/app/employee/dependents"   element={<Dependents />} />
            <Route path="/app/employee/leave"        element={<LeaveCenter />} />
            <Route path="/app/employee/attendance"   element={<AttendancePage />} />
            <Route path="/app/employee/profile"      element={<EmployeeProfile />} />
          </Route>

          {/* ═══ MANAGER ═══ */}
          <Route element={<ProtectedRoute role="manager"><ManagerLayout /></ProtectedRoute>}>
            <Route path="/app/manager"               element={<ManagerDashboard />} />
            <Route path="/app/manager/approvals"     element={<PendingApprovals />} />
            <Route path="/app/manager/team"          element={<TeamRequests />} />
            <Route path="/app/manager/team-operations" element={<ManagerTeamOperations />} />
            <Route path="/app/manager/attendance" element={<AttendancePage teamMode />} />
            <Route path="/app/manager/requests/new"  element={<NewRequest />} />
            <Route path="/app/manager/requests/new/:type" element={<NewRequest />} />
            <Route path="/app/manager/requests/:id" element={<RequestDetails />} />
          </Route>

          {/* ═══ ADMIN ═══ */}
          <Route element={<ProtectedRoute role="admin"><AdminLayout /></ProtectedRoute>}>
            <Route path="/app/admin"                 element={<AdminDashboard />} />
            <Route path="/app/admin/requests"        element={<AdminRequests />} />
            <Route path="/app/admin/approvals"      element={<PendingApprovals />} />
            <Route path="/app/admin/requests/:id"    element={<RequestDetails />} />
            <Route path="/app/admin/request-types"   element={<RequestTypes />} />
            <Route path="/app/admin/organization"    element={<OrganizationCatalog />} />
            <Route path="/app/admin/employees"       element={<Employees />} />
            <Route path="/app/admin/reports"         element={<Reports />} />
            <Route path="/app/admin/settings"        element={<Settings />} />
          </Route>

          {/* ═══ PLATFORM ADMIN ═══ */}
          <Route element={<ProtectedRoute role="platform_admin"><PlatformLayout /></ProtectedRoute>}>
            <Route path="/platform"           element={<PlatformDashboard />} />
            <Route path="/platform/tenants"   element={<PlatformTenants />} />
            <Route path="/platform/settings"  element={<PlatformSettings />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  )
}

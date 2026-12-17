import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { RequireRole } from './components/common/RequireRole.tsx'
import { LoadingState } from './components/ui/Spinner.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { AppLayout, PublicSiteLayout, WorkerLayout } from './layouts/index.ts'
import { HomePage } from './pages/public/HomePage.tsx'

const QrReportEntryPage = lazy(async () => {
  const m = await import('./pages/public/QrReportEntryPage.tsx')
  return { default: m.QrReportEntryPage }
})

const LoginPage = lazy(async () => {
  const m = await import('./pages/public/LoginPage.tsx')
  return { default: m.LoginPage }
})

const RegisterPage = lazy(async () => {
  const m = await import('./pages/public/RegisterPage.tsx')
  return { default: m.RegisterPage }
})

const ForgotPasswordPage = lazy(async () => {
  const m = await import('./pages/public/ForgotPasswordPage.tsx')
  return { default: m.ForgotPasswordPage }
})

const ResetPasswordPage = lazy(async () => {
  const m = await import('./pages/public/ResetPasswordPage.tsx')
  return { default: m.ResetPasswordPage }
})

const PolicyPage = lazy(async () => {
  const m = await import('./pages/public/PolicyPage.tsx')
  return { default: m.PolicyPage }
})

const CitizenPage = lazy(async () => {
  const m = await import('./pages/citizen/CitizenPage.tsx')
  return { default: m.CitizenPage }
})

const WorkerPage = lazy(async () => {
  const m = await import('./pages/worker/WorkerPage.tsx')
  return { default: m.WorkerPage }
})

const WorkerProfilePage = lazy(async () => {
  const m = await import('./pages/worker/WorkerProfilePage.tsx')
  return { default: m.WorkerProfilePage }
})

const AdminPage = lazy(async () => {
  const m = await import('./pages/admin/AdminPage.tsx')
  return { default: m.AdminPage }
})

const DesignSystemPage = lazy(async () => {
  const m = await import('./pages/system/DesignSystemPage.tsx')
  return { default: m.DesignSystemPage }
})

const NotFoundPage = lazy(async () => {
  const m = await import('./pages/NotFoundPage.tsx')
  return { default: m.NotFoundPage }
})

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<LoadingState label="Loading workspace" />}>
          <Routes>
            <Route element={<PublicSiteLayout />}>
              <Route index element={<HomePage />} />
              <Route path="report" element={<QrReportEntryPage />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="login/admin" element={<LoginPage fixedPortal="admin" />} />
              <Route path="login/citizen" element={<LoginPage fixedPortal="citizen" />} />
              <Route path="login/worker" element={<LoginPage fixedPortal="worker" />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
              <Route path="reset-password" element={<ResetPasswordPage />} />
              <Route path="privacy" element={<PolicyPage title="Privacy" />} />
              <Route path="terms" element={<PolicyPage title="Terms" />} />
            </Route>
            <Route
              path="citizen"
              element={
                <RequireRole roles={['citizen']}>
                  <Navigate replace to="/citizen/dashboard" />
                </RequireRole>
              }
            />
            <Route
              path="citizen/dashboard"
              element={
                <RequireRole roles={['citizen']}>
                  <CitizenPage />
                </RequireRole>
              }
            />
            <Route
              path="worker"
              element={
                <RequireRole roles={['worker']}>
                  <WorkerLayout />
                </RequireRole>
              }
            >
              <Route index element={<Navigate replace to="dashboard" />} />
              <Route path="dashboard" element={<WorkerPage />} />
              <Route path="profile" element={<WorkerProfilePage />} />
            </Route>
            <Route element={<AppLayout />}>
              <Route
                path="admin"
                element={
                  <RequireRole roles={['super_admin', 'ward_admin', 'admin']}>
                    <Navigate replace to="/admin/dashboard" />
                  </RequireRole>
                }
              />
              <Route
                path="admin/dashboard"
                element={
                  <RequireRole roles={['super_admin', 'ward_admin', 'admin']}>
                    <AdminPage />
                  </RequireRole>
                }
              />
              <Route
                path="system"
                element={
                  <RequireRole roles={['super_admin', 'ward_admin', 'admin']}>
                    <DesignSystemPage />
                  </RequireRole>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App

import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import AppShell from './components/AppShell'
import { LoadingState, RetryState } from './components/ui'
import DashboardPage from './pages/DashboardPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import InvitationsPage from './pages/InvitationsPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import SettingsPage from './pages/SettingsPage'
import VerificationPage from './pages/VerificationPage'
import TaskDetailsPage from './pages/TaskDetailsPage'
import TasksPage from './pages/TasksPage'
import TeamsPage from './pages/TeamsPage'

function ProtectedRoute({ children }) {
  const { token, authLoading, authCheckError, sessionExpired, retryAuthCheck } = useAuth()
  const location = useLocation()
  if (authLoading) return <LoadingState label="Checking your session..." />
  if (authCheckError) {
    return <RetryState title="Your session could not be verified" message={authCheckError} onRetry={retryAuthCheck} />
  }
  return token
    ? children
    : <Navigate
      to="/login"
      replace
      state={{
        ...(sessionExpired ? { sessionExpired: true } : {}),
        from: { pathname: location.pathname, search: location.search, hash: location.hash },
      }}
    />
}

function GuestRoute({ children }) {
  const { token, authLoading, authCheckError } = useAuth()
  if (authLoading) return <LoadingState label="Checking your session..." />
  return token && !authCheckError ? <Navigate to="/dashboard" replace /> : children
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<GuestRoute><LoginPage /></GuestRoute>} />
      <Route path="/register" element={<GuestRoute><RegisterPage /></GuestRoute>} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerificationPage />} />
      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/teams" element={<TeamsPage />} />
        <Route path="/invitations/:invitationId?" element={<InvitationsPage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/tasks/:taskId" element={<TaskDetailsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App

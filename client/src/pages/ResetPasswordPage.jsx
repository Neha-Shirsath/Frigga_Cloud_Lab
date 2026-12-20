import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, ErrorNotice, Field } from '../components/ui'
import api from '../services/api'
import { getErrorMessage } from '../utils/data'

export default function ResetPasswordPage() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (window.location.hash) {
      navigate('/reset-password', { replace: true })
    }
  }, [navigate])

  async function submit(event) {
    event.preventDefault()
    if (newPassword.length < 8 || !newPassword.trim()) {
      setError('Password must be at least 8 characters long and cannot be blank.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('The passwords do not match.')
      return
    }
    if (!token) {
      setError('This password reset link is invalid or has expired.')
      return
    }

    setLoading(true)
    setError('')
    try {
      await api.post('/auth/reset-password', { token, newPassword })
      setSuccess(true)
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not reset your password. Request a new link and try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Link to="/login" className="text-sm font-bold text-indigo-600 hover:text-indigo-700">TeamSync</Link>
        <h1 className="mt-7 text-2xl font-bold tracking-tight text-slate-900">Set a new password</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Choose a password with at least 8 characters.</p>
        <ErrorNotice message={error} />
        {success ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
              Your password was reset. Sign in with your new password.
            </p>
            <Button className="w-full" onClick={() => navigate('/login', { replace: true, state: { passwordReset: true } })}>Continue to sign in</Button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} required />
            <Field label="Confirm new password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required />
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Resetting...' : 'Reset password'}
            </Button>
          </form>
        )}
        <p className="mt-6 text-center text-sm text-slate-500">
          Need a fresh link? <Link to="/forgot-password" className="font-semibold text-indigo-600 hover:text-indigo-700">Request another</Link>
        </p>
      </section>
    </main>
  )
}

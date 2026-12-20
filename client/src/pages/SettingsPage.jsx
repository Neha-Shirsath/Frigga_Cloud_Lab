import { useState } from 'react'
import { Button, ErrorNotice, Field, PageHeader } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import api from '../services/api'
import { getErrorMessage } from '../utils/data'
import { useNavigate } from 'react-router-dom'

export default function SettingsPage() {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { logout } = useAuth()
  const navigate = useNavigate()

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (newPassword.length < 8 || !newPassword.trim()) {
      setError('New password must be at least 8 characters long and cannot be blank.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.')
      return
    }

    setLoading(true)
    try {
      await api.patch('/auth/change-password', { currentPassword, newPassword })
      logout()
      navigate('/login', { replace: true, state: { passwordChanged: true } })
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not change your password. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="ACCOUNT"
        title="Settings"
        description="Update your sign-in credentials."
      />
      <section className="max-w-2xl rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 sm:p-7">
        <h2 className="text-lg font-bold text-slate-900">Change password</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">For your security, you will be signed out after changing your password.</p>
        <ErrorNotice message={error} />
        <form onSubmit={submit} className="mt-5 space-y-4">
          <Field label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required />
          <Field label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} required />
          <Field label="Confirm new password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required />
          <div className="flex justify-end border-t border-slate-100 pt-4">
            <Button type="submit" disabled={loading}>{loading ? 'Updating...' : 'Update password'}</Button>
          </div>
        </form>
      </section>
    </>
  )
}

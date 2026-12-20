import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorNotice, Field } from '../components/ui'
import api from '../services/api'
import { getErrorMessage } from '../utils/data'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function submit(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setMessage('')
    try {
      const { data } = await api.post('/auth/forgot-password', { email })
      setMessage(data.message)
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not process your request. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Link to="/login" className="text-sm font-bold text-indigo-600 hover:text-indigo-700">TeamSync</Link>
        <h1 className="mt-7 text-2xl font-bold tracking-tight text-slate-900">Forgot your password?</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Enter your account email. If it is registered, we will send a password reset link.</p>
        <ErrorNotice message={error} />
        {message ? (
          <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{message}</p>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="Work email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Sending...' : 'Send reset link'}
            </Button>
          </form>
        )}
        <p className="mt-6 text-center text-sm text-slate-500">
          Remembered it? <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-700">Sign in</Link>
        </p>
      </section>
    </main>
  )
}

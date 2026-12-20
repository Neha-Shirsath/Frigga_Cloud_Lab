import { useState } from 'react'
import { ArrowRight, CheckCircle2, Layers3, LockKeyhole } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorNotice, Field } from '../components/ui'
import { getErrorMessage } from '../utils/data'
import { useAuth } from '../context/AuthContext'
import api from '../services/api'

export default function LoginPage() {
  const [values, setValues] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [verificationRequired, setVerificationRequired] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)
  const [resendError, setResendError] = useState('')
  const [resendMessage, setResendMessage] = useState('')
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const registered = location.state?.registered
  const verificationRequested = location.state?.verificationRequested
  const sessionExpired = location.state?.sessionExpired
  const passwordReset = location.state?.passwordReset
  const passwordChanged = location.state?.passwordChanged

  async function submit(event) {
    event.preventDefault()
    setError('')
    setVerificationRequired(false)
    setResendError('')
    setResendMessage('')
    setLoading(true)
    try {
      await login({ email: values.email, password: values.password })
      const returnTo = location.state?.from
      const destination = typeof returnTo?.pathname === 'string' &&
        returnTo.pathname.startsWith('/') &&
        !returnTo.pathname.startsWith('//')
        ? `${returnTo.pathname}${returnTo.search || ''}${returnTo.hash || ''}`
        : '/dashboard'
      navigate(destination, { replace: true })
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to sign in. Please try again.'))
      setVerificationRequired(requestError.response?.data?.code === 'EMAIL_NOT_VERIFIED')
    } finally {
      setLoading(false)
    }
  }

  async function resendVerification() {
    setResendLoading(true)
    setResendError('')
    setResendMessage('')
    try {
      const { data } = await api.post('/auth/resend-verification', { email: values.email })
      setResendMessage(data.message)
    } catch (requestError) {
      setResendError(getErrorMessage(requestError, 'Could not resend verification email. Please try again.'))
    } finally {
      setResendLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[1fr_0.92fr]">
      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10 lg:px-14">
        <div className="w-full max-w-[420px]">
          <Link to="/login" className="mb-12 inline-flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg font-black text-white shadow-lg shadow-indigo-200">t</span>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">TeamSync</span>
          </Link>
          <div className="mb-8">
            <p className="mb-2 text-sm font-bold text-indigo-600">WELCOME BACK</p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">Sign in to your workspace</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Bring your team, tasks, and progress into focus.</p>
          </div>
          {registered && (
            <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 size={17} /> Account created. You can sign in now.
            </div>
          )}
          {verificationRequested && (
            <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800" role="status">
              If an account can be created for this email, verification instructions will be sent. Check your inbox, or sign in and request another email.
            </div>
          )}
          {sessionExpired && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
              Your session has expired. Please sign in again.
            </div>
          )}
          {(passwordReset || passwordChanged) && (
            <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
              {passwordReset ? 'Password reset successfully. Sign in with your new password.' : 'Password changed successfully. Sign in again.'}
            </div>
          )}
          <ErrorNotice message={error} />
          <form onSubmit={submit} className="space-y-5">
            <Field label="Work email" type="email" autoComplete="email" placeholder="you@company.com" value={values.email} onChange={(event) => {
              setValues({ ...values, email: event.target.value })
              setVerificationRequired(false)
              setResendMessage('')
              setResendError('')
            }} required />
            <Field label="Password" type="password" autoComplete="current-password" placeholder="Enter your password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} required />
            <p className="-mt-2 text-right text-sm">
              <Link to="/forgot-password" className="font-semibold text-indigo-600 hover:text-indigo-700">Forgot password?</Link>
            </p>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign in'}
              {!loading && <ArrowRight size={17} />}
            </Button>
          </form>
          {verificationRequired && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm leading-6 text-amber-900">Your email address must be verified before you can sign in.</p>
              <ErrorNotice message={resendError} />
              {resendMessage && <p className="mt-3 text-sm text-emerald-800" role="status">{resendMessage}</p>}
              <Button
                type="button"
                variant="secondary"
                className="mt-3 w-full"
                disabled={resendLoading || !values.email}
                onClick={resendVerification}
              >
                {resendLoading ? 'Sending...' : 'Resend verification email'}
              </Button>
            </div>
          )}
          <p className="mt-7 text-center text-sm text-slate-500">
            New to TeamSync? <Link to="/register" className="font-semibold text-indigo-600 hover:text-indigo-700">Create an account</Link>
          </p>
          <p className="mt-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <LockKeyhole size={13} /> Your workspace is protected by secure authentication.
          </p>
        </div>
      </section>
      <aside className="relative hidden min-h-screen overflow-hidden bg-[#171742] px-12 py-16 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-32 -top-32 h-[440px] w-[440px] rounded-full border border-white/10" />
        <div className="absolute -right-16 -top-16 h-[310px] w-[310px] rounded-full border border-white/10" />
        <div className="relative z-10 ml-auto flex w-full max-w-[500px] flex-1 flex-col justify-center">
          <div className="mb-7 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-400/20 text-indigo-200">
            <Layers3 size={27} />
          </div>
          <p className="mb-4 text-sm font-bold uppercase tracking-[0.18em] text-indigo-200">One team. One direction.</p>
          <h2 className="max-w-lg text-4xl font-bold leading-tight tracking-tight">Make meaningful progress, together.</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-indigo-100/70">A calmer place to bring projects, people, and priorities together.</p>
          <div className="mt-10 space-y-4">
            {['Keep team work organized', 'Know what needs attention', 'Make collaboration feel effortless'].map((item) => (
              <div key={item} className="flex items-center gap-3 text-sm text-indigo-50/90">
                <CheckCircle2 size={18} className="text-emerald-300" /> {item}
              </div>
            ))}
          </div>
        </div>
        <p className="relative z-10 text-xs text-indigo-200/50">TeamSync · Team collaboration, made clear.</p>
      </aside>
    </div>
  )
}

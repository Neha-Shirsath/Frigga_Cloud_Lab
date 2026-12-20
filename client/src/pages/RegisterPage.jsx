import { useState } from 'react'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, ErrorNotice, Field } from '../components/ui'
import { getErrorMessage } from '../utils/data'
import { useAuth } from '../context/AuthContext'

export default function RegisterPage() {
  const [values, setValues] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { register } = useAuth()
  const navigate = useNavigate()

  async function submit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await register(values)
      navigate('/login', { replace: true, state: { verificationRequested: true } })
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to create your account.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[0.92fr_1fr]">
      <aside className="relative hidden min-h-screen overflow-hidden bg-[#171742] px-12 py-16 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -left-36 -bottom-36 h-[480px] w-[480px] rounded-full border border-white/10" />
        <div className="relative z-10 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-500 text-lg font-black">t</span>
          <span className="text-lg font-extrabold">TeamSync</span>
        </div>
        <div className="relative z-10 mx-auto max-w-md">
          <div className="mb-7 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-400/20 text-indigo-200">
            <CheckCircle2 size={26} />
          </div>
          <h2 className="text-4xl font-bold leading-tight tracking-tight">Start with the team you have.</h2>
          <p className="mt-5 text-base leading-7 text-indigo-100/70">Create your account, set up a workspace, and get your next project moving.</p>
          <div className="mt-9 rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-sm leading-6 text-indigo-50/80">“Clarity gives good teams room to do their best work.”</p>
          </div>
        </div>
        <p className="relative z-10 text-xs text-indigo-200/50">Simple tools for teams that care about the work.</p>
      </aside>
      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10 lg:px-14">
        <div className="w-full max-w-[420px]">
          <Link to="/login" className="mb-12 inline-flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg font-black text-white">t</span>
            <span className="text-lg font-extrabold text-slate-900">TeamSync</span>
          </Link>
          <div className="mb-8">
            <p className="mb-2 text-sm font-bold text-indigo-600">GET STARTED</p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">Create your account</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Sign up to start organizing work with your team.</p>
          </div>
          <ErrorNotice message={error} />
          <form onSubmit={submit} className="space-y-5">
            <Field label="Full name" autoComplete="name" placeholder="Your name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} required maxLength={100} />
            <Field label="Work email" type="email" autoComplete="email" placeholder="you@company.com" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} required />
            <Field label="Password" type="password" autoComplete="new-password" placeholder="At least 8 characters" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} required minLength={8} />
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Creating account...' : 'Create account'}
              {!loading && <ArrowRight size={17} />}
            </Button>
          </form>
          <p className="mt-7 text-center text-sm text-slate-500">
            Already have an account? <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-700">Sign in</Link>
          </p>
        </div>
      </section>
    </div>
  )
}

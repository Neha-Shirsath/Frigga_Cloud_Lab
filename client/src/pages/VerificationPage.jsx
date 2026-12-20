import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, ErrorNotice } from '../components/ui'
import api from '../services/api'
import { getErrorMessage } from '../utils/data'

export default function VerificationPage() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '')
  const [status, setStatus] = useState(token ? 'loading' : 'error')
  const [message, setMessage] = useState(token ? '' : 'This verification link is missing its token.')
  const verificationRequest = useRef(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (window.location.hash) {
      navigate('/verify-email', { replace: true })
    }
    if (!token) return undefined

    if (!verificationRequest.current) {
      verificationRequest.current = api.post('/auth/verify-email', { token })
    }

    let active = true
    verificationRequest.current
      .then(({ data }) => {
        if (active) {
          setMessage(data.message)
          setStatus('success')
        }
      })
      .catch((error) => {
        if (active) {
          setMessage(getErrorMessage(error, 'This verification link is invalid, expired, or already used.'))
          setStatus('error')
        }
      })

    return () => { active = false }
  }, [navigate, token])

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Link to="/login" className="text-sm font-bold text-indigo-600 hover:text-indigo-700">TeamSync</Link>
        <h1 className="mt-7 text-2xl font-bold tracking-tight text-slate-900">Email verification</h1>
        {status === 'loading' ? (
          <p className="mt-5 text-sm text-slate-600" role="status">Verifying your email address...</p>
        ) : status === 'success' ? (
          <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
            {message}
          </p>
        ) : (
          <div className="mt-5">
            <ErrorNotice message={message} />
            <p className="text-sm leading-6 text-slate-500">Sign in with your account to request another verification email.</p>
          </div>
        )}
        {status !== 'loading' && (
          <Button className="mt-6 w-full" onClick={() => navigate('/login', { replace: true })}>
            Continue to sign in
          </Button>
        )}
      </section>
    </main>
  )
}

import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  Layers3,
  LoaderCircle,
  Sparkles,
} from 'lucide-react'
import { getHealthStatus } from './services/api'

function App() {
  const [connection, setConnection] = useState({
    state: 'checking',
    message: 'Connecting to the TeamSync API…',
  })

  useEffect(() => {
    let active = true

    getHealthStatus()
      .then((health) => {
        if (active) {
          setConnection({
            state: 'connected',
            message: health.message || 'The API is healthy and ready.',
          })
        }
      })
      .catch(() => {
        if (active) {
          setConnection({
            state: 'error',
            message: 'Could not reach the API. Make sure the backend is running.',
          })
        }
      })

    return () => {
      active = false
    }
  }, [])

  const connectionStyles = {
    checking: 'bg-amber-50 text-amber-800 ring-amber-200',
    connected: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    error: 'bg-rose-50 text-rose-800 ring-rose-200',
  }

  const StatusIcon =
    connection.state === 'checking'
      ? LoaderCircle
      : connection.state === 'connected'
        ? Check
        : CircleAlert

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12 sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-36 -top-40 h-96 w-96 rounded-full bg-indigo-200/50 blur-3xl" />
        <div className="absolute -bottom-48 -right-32 h-[28rem] w-[28rem] rounded-full bg-violet-200/50 blur-3xl" />
      </div>

      <section className="relative w-full max-w-5xl overflow-hidden rounded-[2rem] border border-white/80 bg-white/85 shadow-2xl shadow-indigo-950/10 backdrop-blur-xl">
        <header className="flex items-center justify-between border-b border-slate-100 px-6 py-5 sm:px-10">
          <a className="flex items-center gap-3 text-slate-900" href="/" aria-label="TeamSync home">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/20">
              <Layers3 size={21} strokeWidth={2.2} />
            </span>
            <span className="text-lg font-bold tracking-tight">teamsync</span>
          </a>
          <span className="hidden items-center gap-2 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-500 sm:flex">
            <Sparkles size={14} className="text-indigo-500" />
            Teamwork, in sync
          </span>
        </header>

        <div className="grid gap-12 px-6 py-14 sm:px-10 sm:py-20 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-16">
          <div>
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
              Your team&apos;s next chapter
            </p>
            <h1 className="max-w-xl text-4xl font-bold leading-[1.1] tracking-tight text-slate-950 sm:text-6xl">
              Great work happens <span className="text-indigo-600">together.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-slate-600 sm:text-lg">
              A calmer, clearer way to bring your team and projects together. TeamSync is getting
              ready for your first collaboration.
            </p>
            <a
              className="mt-8 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:-translate-y-0.5 hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              href="#api-status"
            >
              Check API status
              <ArrowUpRight size={17} />
            </a>
          </div>

          <aside
            id="api-status"
            className="rounded-2xl border border-slate-100 bg-slate-50/80 p-5 sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Development environment</p>
                <p className="mt-1 text-sm text-slate-500">
                  Frontend and backend connectivity
                </p>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-slate-200/70">
                <Layers3 size={19} />
              </span>
            </div>

            <div
              className={`mt-6 flex items-start gap-3 rounded-xl p-4 text-sm ring-1 ${connectionStyles[connection.state]}`}
              role="status"
              aria-live="polite"
            >
              <StatusIcon
                className={`mt-0.5 shrink-0 ${connection.state === 'checking' ? 'animate-spin' : ''}`}
                size={17}
              />
              <div>
                <p className="font-semibold">
                  {connection.state === 'connected'
                    ? 'Backend connected'
                    : connection.state === 'error'
                      ? 'Backend unavailable'
                      : 'Checking connection'}
                </p>
                <p className="mt-1 leading-5 opacity-85">{connection.message}</p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-slate-200/80 pt-4 text-xs text-slate-500">
              <span>API health check</span>
              <code className="rounded-md bg-white px-2 py-1 font-mono text-slate-600 ring-1 ring-slate-200">
                GET /api/health
              </code>
            </div>
          </aside>
        </div>

        <footer className="flex flex-col gap-2 border-t border-slate-100 px-6 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <span>Built for teams that move work forward.</span>
          <span>TeamSync · Module 1</span>
        </footer>
      </section>
    </main>
  )
}

export default App

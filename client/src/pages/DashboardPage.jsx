import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, CircleDashed, Clock3, Plus, UsersRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, EmptyState, LoadingState, PageHeader, RetryState, StatusBadge } from '../components/ui'
import api from '../services/api'
import { formatDate, getErrorMessage, getId } from '../utils/data'

function StatCard({ label, value, note, icon: Icon, tone }) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600',
    blue: 'bg-blue-50 text-blue-600',
    amber: 'bg-amber-50 text-amber-600',
    emerald: 'bg-emerald-50 text-emerald-600',
  }
  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{value}</p>
        </div>
        <span className={`grid h-10 w-10 place-items-center rounded-xl ${tones[tone]}`}><Icon size={19} /></span>
      </div>
      <p className="mt-3 text-xs text-slate-400">{note}</p>
    </article>
  )
}

export default function DashboardPage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [summary, setSummary] = useState({ teams: [], tasks: [] })
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    async function loadDashboard() {
      setLoading(true)
      setError('')
      try {
        const { data } = await api.get('/teams')
        const teams = data.teams || []
        const taskResponses = await Promise.all(
          teams.map((team) => api.get(`/teams/${getId(team)}/tasks`)),
        )
        if (active) {
          setSummary({
            teams,
            tasks: taskResponses.flatMap((response) => response.data.tasks || []),
          })
        }
      } catch (requestError) {
        if (active) setError(getErrorMessage(requestError, 'Could not load your workspace.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    loadDashboard()
    return () => { active = false }
  }, [reloadKey])

  const { teams, tasks } = summary
  const pending = tasks.filter((task) => task.status === 'todo').length
  const inProgress = tasks.filter((task) => task.status === 'in-progress').length
  const completed = tasks.filter((task) => task.status === 'completed').length
  const teamNames = Object.fromEntries(teams.map((team) => [getId(team), team.name]))
  const recentTasks = [...tasks].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5)

  return (
    <>
      <PageHeader
        eyebrow="OVERVIEW"
        title="Your workspace"
        description="A clear view of your teams and the work moving forward."
        actions={<Button onClick={() => navigate('/tasks')}><Plus size={16} /> View tasks</Button>}
      />
      {loading ? <LoadingState label="Gathering your workspace data..." /> : error ? (
        <RetryState
          title="Workspace data is unavailable"
          message={error}
          onRetry={() => {
            setError('')
            setLoading(true)
            setReloadKey((current) => current + 1)
          }}
        />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Total teams" value={teams.length} note="Teams you belong to" icon={UsersRound} tone="indigo" />
            <StatCard label="Total tasks" value={tasks.length} note="Across all your teams" icon={CircleDashed} tone="blue" />
            <StatCard label="To do" value={pending} note="Ready to be picked up" icon={CircleDashed} tone="amber" />
            <StatCard label="In progress" value={inProgress} note="Currently being worked on" icon={Clock3} tone="blue" />
            <StatCard label="Completed" value={completed} note="Tasks marked complete" icon={CheckCircle2} tone="emerald" />
          </section>

          <section className="mt-7 grid gap-6 xl:grid-cols-[1.55fr_0.85fr]">
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/40">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-bold text-slate-900">Recent tasks</h2>
                  <p className="mt-0.5 text-xs text-slate-400">Latest work across your teams</p>
                </div>
                <Link to="/tasks" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">All tasks <ArrowRight size={15} /></Link>
              </div>
              {recentTasks.length ? (
                <div className="divide-y divide-slate-100">
                  {recentTasks.map((task) => (
                    <Link key={getId(task)} to={`/tasks/${getId(task)}`} className="flex items-center gap-4 px-5 py-4 transition hover:bg-slate-50 sm:px-6">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><CheckCircle2 size={18} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-800">{task.title}</span>
                        <span className="mt-1 block text-xs text-slate-400">{teamNames[getId(task.team)] || 'Team'} · {task.assignedTo?.name || 'Unassigned'}</span>
                      </span>
                      <span className="hidden sm:block"><StatusBadge status={task.status} /></span>
                      <span className="hidden w-24 text-right text-xs text-slate-400 lg:block">{formatDate(task.dueDate)}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="p-5">
                  <EmptyState icon={CheckCircle2} title="No tasks yet" description={teams.length ? 'Create a task to give your team a clear next step.' : 'Create a team first, then add your first task.'} action={<Button variant="secondary" onClick={() => navigate(teams.length ? '/tasks' : '/teams')}>{teams.length ? 'Go to tasks' : 'Create a team'}</Button>} />
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 sm:p-6">
              <div className="mb-5">
                <h2 className="font-bold text-slate-900">Your teams</h2>
                <p className="mt-0.5 text-xs text-slate-400">{teams.length} active workspace{teams.length === 1 ? '' : 's'}</p>
              </div>
              {teams.length ? (
                <div className="space-y-3">
                  {teams.slice(0, 5).map((team) => (
                    <Link key={getId(team)} to="/teams" className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition hover:border-indigo-100 hover:bg-indigo-50/40">
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-violet-50 text-sm font-bold text-violet-700">{team.name?.slice(0, 1).toUpperCase() || 'T'}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-800">{team.name}</span>
                        <span className="text-xs text-slate-400">{team.members?.length || 0} members</span>
                      </span>
                      <ArrowRight size={16} className="text-slate-300" />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState icon={UsersRound} title="No teams yet" description="Create your first team to start collaborating." action={<Button onClick={() => navigate('/teams')}>Create team</Button>} />
              )}
              {teams.length > 5 && <Link to="/teams" className="mt-4 inline-flex text-sm font-semibold text-indigo-600 hover:text-indigo-700">View all teams <ArrowRight size={14} className="ml-1" /></Link>}
            </div>
          </section>
        </>
      )}
    </>
  )
}

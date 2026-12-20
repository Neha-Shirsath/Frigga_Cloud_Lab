import { useEffect, useState } from 'react'
import { ArrowUpRight, CheckSquare2, Edit3, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button, EmptyState, ErrorNotice, LoadingState, Modal, PageHeader, PaginationControls, RetryState, SelectField, StatusBadge } from '../components/ui'
import TaskForm from '../components/TaskForm'
import api from '../services/api'
import { formatDate, getErrorMessage, getId } from '../utils/data'

export default function TasksPage() {
  const [teams, setTeams] = useState([])
  const [teamId, setTeamId] = useState('')
  const [tasks, setTasks] = useState([])
  const [loadingTeams, setLoadingTeams] = useState(true)
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [error, setError] = useState('')
  const [teamLoadError, setTeamLoadError] = useState('')
  const [taskLoadError, setTaskLoadError] = useState('')
  const [loadedTeamId, setLoadedTeamId] = useState('')
  const [teamReloadKey, setTeamReloadKey] = useState(0)
  const [taskReloadKey, setTaskReloadKey] = useState(0)
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('createdAt:desc')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 0, totalItems: 0 })
  const [formTask, setFormTask] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    async function loadTeams() {
      try {
        const { data } = await api.get('/teams')
        if (active) {
          const nextTeams = data.teams || []
          setTeams(nextTeams)
          setTeamId((current) => current || (nextTeams[0] ? getId(nextTeams[0]) : ''))
        }
      } catch (requestError) {
        if (active) setTeamLoadError(getErrorMessage(requestError, 'Could not load teams.'))
      } finally {
        if (active) setLoadingTeams(false)
      }
    }
    loadTeams()
    return () => { active = false }
  }, [teamReloadKey])

  useEffect(() => {
    if (!teamId) {
      return
    }
    let active = true
    async function loadTasks() {
      setLoadingTasks(true)
      setTaskLoadError('')
      try {
        const [sortBy, sortOrder] = sort.split(':')
        const params = {
          page,
          limit: 20,
          sortBy,
          sortOrder,
          ...(filter === 'all' ? {} : { status: filter }),
        }
        const { data } = await api.get(`/teams/${teamId}/tasks`, { params })
        if (active) {
          setTasks(data.data || [])
          setPagination({
            currentPage: data.currentPage,
            totalPages: data.totalPages,
            totalItems: data.totalItems,
          })
          setLoadedTeamId(teamId)
          if (data.totalPages > 0 && page > data.totalPages) {
            setPage(data.totalPages)
          }
        }
      } catch (requestError) {
        if (active) setTaskLoadError(getErrorMessage(requestError, 'Could not load tasks.'))
      } finally {
        if (active) setLoadingTasks(false)
      }
    }
    loadTasks()
    return () => { active = false }
  }, [teamId, taskReloadKey, filter, page, sort])

  const activeTeam = teams.find((team) => getId(team) === teamId)
  const currentTasks = loadedTeamId === teamId ? tasks : []
  const visiblePagination = loadedTeamId === teamId
    ? pagination
    : { currentPage: page, totalPages: 0, totalItems: 0 }

  async function saveTask(values) {
    setSaving(true)
    try {
      if (formTask) {
        await api.patch(`/tasks/${getId(formTask)}`, values)
      } else {
        await api.post(`/teams/${teamId}/tasks`, values)
      }
      setFormOpen(false)
      setFormTask(null)
      if (!formTask) setPage(1)
      setTaskReloadKey((current) => current + 1)
    } finally {
      setSaving(false)
    }
  }

  async function assignTask(task, assignedTo) {
    if (!assignedTo) return
    setError('')
    try {
      const { data } = await api.patch(`/tasks/${getId(task)}/assign`, { assignedTo })
      setTasks((current) => current.map((item) => getId(item) === getId(task) ? data.task : item))
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not assign this task.'))
    }
  }

  async function deleteTask(task) {
    if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return
    setError('')
    try {
      await api.delete(`/tasks/${getId(task)}`)
      setTaskReloadKey((current) => current + 1)
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not delete this task.'))
    }
  }

  function startCreate() {
    setFormTask(null)
    setFormOpen(true)
  }

  function startEdit(task) {
    setFormTask(task)
    setFormOpen(true)
  }

  return (
    <>
      <PageHeader
        eyebrow="WORK MANAGEMENT"
        title="Tasks"
        description="Plan the next step, make ownership clear, and keep work moving."
        actions={
          <>
            <SelectField aria-label="Select team" className="min-w-44" value={teamId} disabled={loadingTeams || !teams.length} onChange={(event) => {
              setTeamId(event.target.value)
              setPage(1)
            }}>
              {teams.length ? teams.map((team) => <option key={getId(team)} value={getId(team)}>{team.name}</option>) : <option value="">No teams</option>}
            </SelectField>
            <Button onClick={startCreate} disabled={!teamId}><Plus size={16} /> New task</Button>
          </>
        }
      />
      <ErrorNotice message={error} onDismiss={() => setError('')} />

      {loadingTeams ? <LoadingState label="Loading your teams..." /> : teamLoadError ? (
        <RetryState
          title="Teams could not be loaded"
          message={teamLoadError}
          onRetry={() => {
            setTeamLoadError('')
            setLoadingTeams(true)
            setTeamReloadKey((current) => current + 1)
          }}
        />
      ) : !teams.length ? (
        <EmptyState icon={CheckSquare2} title="Create a team before adding tasks" description="Tasks belong to a team workspace. Set up a team first to get started." action={<Link to="/teams"><Button>Go to teams</Button></Link>} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-500">{activeTeam ? <><span className="font-semibold text-slate-800">{activeTeam.name}</span> · {visiblePagination.totalItems} task{visiblePagination.totalItems === 1 ? '' : 's'}</> : 'Choose a team'}</p>
            <div className="flex flex-wrap items-center gap-2">
              <SelectField aria-label="Sort tasks" className="min-w-40" value={sort} onChange={(event) => {
                setSort(event.target.value)
                setPage(1)
              }}>
                <option value="createdAt:desc">Newest first</option>
                <option value="dueDate:asc">Due date</option>
                <option value="title:asc">Title A–Z</option>
                <option value="priority:desc">Priority</option>
              </SelectField>
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {[
                ['all', 'All'],
                ['todo', 'To do'],
                ['in-progress', 'In progress'],
                ['completed', 'Completed'],
              ].map(([value, label]) => (
                <button key={value} onClick={() => {
                  setFilter(value)
                  setPage(1)
                }} aria-pressed={filter === value} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${filter === value ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>{label}</button>
              ))}
              </div>
            </div>
          </div>

          {loadingTasks ? <LoadingState label="Loading team tasks..." /> : taskLoadError ? (
            <RetryState
              title="Tasks could not be loaded"
              message={taskLoadError}
              onRetry={() => {
                setTaskLoadError('')
                setLoadingTasks(true)
                setTaskReloadKey((current) => current + 1)
              }}
            />
          ) : currentTasks.length ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/40">
              <div className="hidden grid-cols-[minmax(210px,1.5fr)_130px_140px_130px_110px] gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.13em] text-slate-400 lg:grid">
                <span>Task</span><span>Status</span><span>Assignee</span><span>Due date</span><span className="text-right">Actions</span>
              </div>
              <div className="divide-y divide-slate-100">
                {currentTasks.map((task) => (
                  <article key={getId(task)} className="grid gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(210px,1.5fr)_130px_140px_130px_110px] lg:items-center">
                    <div className="min-w-0">
                      <Link to={`/tasks/${getId(task)}`} className="group inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-slate-800 hover:text-indigo-700">
                        <span className="truncate">{task.title}</span><ArrowUpRight size={14} className="shrink-0 opacity-0 transition group-hover:opacity-100" />
                      </Link>
                      <p className="mt-1 truncate text-xs text-slate-400">{task.description || 'No description'}</p>
                      <div className="mt-2 flex gap-2 lg:hidden"><StatusBadge status={task.status} /><StatusBadge status={task.priority} /></div>
                    </div>
                    <div className="hidden lg:block"><StatusBadge status={task.status} /><span className="ml-1.5"><StatusBadge status={task.priority} /></span></div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Assign ${task.title}`}
                        value={getId(task.assignedTo)}
                        onChange={(event) => assignTask(task, event.target.value)}
                        className="max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-600 outline-none focus:border-indigo-400"
                      >
                        <option value="" disabled>{task.assignedTo ? 'Select member' : 'Unassigned'}</option>
                        {(activeTeam?.members || []).map((member) => <option key={getId(member)} value={getId(member)}>{member.name || member.email}</option>)}
                      </select>
                    </div>
                    <span className="text-xs text-slate-500"><span className="mr-2 text-slate-400 lg:hidden">Due</span>{formatDate(task.dueDate)}</span>
                    <div className="flex justify-end gap-1">
                      <button onClick={() => startEdit(task)} className="rounded-lg p-2 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600" aria-label={`Edit ${task.title}`}><Edit3 size={16} /></button>
                      <button onClick={() => deleteTask(task)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${task.title}`}><Trash2 size={16} /></button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState icon={CheckSquare2} title={filter === 'all' ? 'No tasks in this team yet' : `No ${filter.replace('-', ' ')} tasks`} description={filter === 'all' ? 'Create a task to give your team a clear next step.' : 'Try a different status filter or add a new task.'} action={filter === 'all' && <Button onClick={startCreate}><Plus size={16} /> Create first task</Button>} />
          )}
          {!loadingTasks && !taskLoadError && (
            <PaginationControls
              currentPage={visiblePagination.currentPage}
              totalPages={visiblePagination.totalPages}
              totalItems={visiblePagination.totalItems}
              itemLabel="tasks"
              onPageChange={setPage}
            />
          )}
        </>
      )}

      {formOpen && (
        <Modal title={formTask ? 'Edit task' : 'Create a task'} description={activeTeam ? `In ${activeTeam.name}` : ''} onClose={() => setFormOpen(false)}>
          <TaskForm task={formTask} onSubmit={saveTask} onCancel={() => setFormOpen(false)} />
          {saving && <span className="sr-only">Saving task</span>}
        </Modal>
      )}
    </>
  )
}

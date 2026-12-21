import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, CheckCircle2, Edit3, MessageSquare, Send, Trash2, UserRound, X } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Button, EmptyState, ErrorNotice, Field, LoadingState, PaginationControls, RetryState, StatusBadge, TextAreaField } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import api from '../services/api'
import { formatDate, getErrorMessage, getId, initials } from '../utils/data'

export default function TaskDetailsPage() {
  const { taskId } = useParams()
  return <TaskDetailsContent key={taskId} taskId={taskId} />
}

function TaskDetailsContent({ taskId }) {
  const { user } = useAuth()
  const [task, setTask] = useState(null)
  const [team, setTeam] = useState(null)
  const [comments, setComments] = useState([])
  const [commentText, setCommentText] = useState('')
  const [commentSearchDraft, setCommentSearchDraft] = useState('')
  const [commentSearch, setCommentSearch] = useState('')
  const [commentPage, setCommentPage] = useState(1)
  const [commentReloadKey, setCommentReloadKey] = useState(0)
  const [commentPagination, setCommentPagination] = useState({ currentPage: 1, totalPages: 0, totalItems: 0 })
  const [loading, setLoading] = useState(true)
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const [commentsError, setCommentsError] = useState('')
  const [commentMutationError, setCommentMutationError] = useState('')
  const [commentSuccess, setCommentSuccess] = useState('')
  const [editingCommentId, setEditingCommentId] = useState('')
  const [editContent, setEditContent] = useState('')
  const [savingCommentId, setSavingCommentId] = useState('')
  const [deletingCommentId, setDeletingCommentId] = useState('')

  useEffect(() => {
    let active = true
    async function loadDetails() {
      setLoading(true)
      setError('')
      try {
        const { data } = await api.get(`/tasks/${taskId}`)
        if (active) {
          setTask(data.task)
          const currentTeamId = getId(data.task?.team)
          if (currentTeamId) {
            const teamResponse = await api.get(`/teams/${currentTeamId}`)
            if (active) setTeam(teamResponse.data.team)
          }
        }
      } catch (requestError) {
        if (active) setError(getErrorMessage(requestError, 'Could not load task details.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    loadDetails()
    return () => { active = false }
  }, [taskId])

  useEffect(() => {
    let active = true
    async function loadComments() {
      setCommentsLoading(true)
      setCommentsError('')
      try {
        const { data } = await api.get(`/tasks/${taskId}/comments`, {
          params: {
            page: commentPage,
            limit: 20,
            sortBy: 'createdAt',
            sortOrder: 'desc',
            ...(commentSearch ? { search: commentSearch } : {}),
          },
        })
        if (active) {
          setComments(data.data || [])
          setCommentPagination({
            currentPage: data.currentPage,
            totalPages: data.totalPages,
            totalItems: data.totalItems,
          })
          if (data.totalPages > 0 && commentPage > data.totalPages) {
            setCommentPage(data.totalPages)
          }
        }
      } catch (requestError) {
        if (active) setCommentsError(getErrorMessage(requestError, 'Comments are unavailable right now.'))
      } finally {
        if (active) setCommentsLoading(false)
      }
    }
    loadComments()
    return () => { active = false }
  }, [taskId, commentPage, commentSearch, commentReloadKey])

  function reloadComments() {
    setCommentReloadKey((current) => current + 1)
  }

  function searchComments(event) {
    event.preventDefault()
    setCommentSearch(commentSearchDraft.trim())
    setCommentPage(1)
  }

  async function addComment(event) {
    event.preventDefault()
    if (!commentText.trim()) return
    setPosting(true)
    setError('')
    setCommentMutationError('')
    setCommentSuccess('')
    try {
      await api.post(`/tasks/${taskId}/comments`, { content: commentText.trim() })
      setCommentText('')
      setCommentPage(1)
      setCommentReloadKey((current) => current + 1)
      setCommentSuccess('Comment added.')
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not add your comment.'))
    } finally {
      setPosting(false)
    }
  }

  const currentUserId = getId(user)
  const isTeamOwner = Boolean(team && getId(team.owner) === currentUserId)

  function startEditing(comment) {
    setCommentMutationError('')
    setCommentSuccess('')
    setEditingCommentId(getId(comment))
    setEditContent(comment.content)
  }

  function cancelEditing() {
    setEditingCommentId('')
    setEditContent('')
    setSavingCommentId('')
  }

  async function saveComment(comment) {
    const commentId = getId(comment)
    if (savingCommentId || !editContent.trim()) return
    setSavingCommentId(commentId)
    setCommentMutationError('')
    setCommentSuccess('')
    try {
      const { data } = await api.patch(`/comments/${commentId}`, { content: editContent.trim() })
      setComments((current) => current.map((item) => (
        getId(item) === commentId ? data.comment : item
      )))
      setEditingCommentId('')
      setEditContent('')
      setCommentSuccess('Comment updated.')
    } catch (requestError) {
      setCommentMutationError(getErrorMessage(requestError, 'Could not update this comment.'))
    } finally {
      setSavingCommentId('')
    }
  }

  async function deleteComment(comment) {
    const commentId = getId(comment)
    if (deletingCommentId) return
    if (!window.confirm('Delete this comment? This cannot be undone.')) return
    setDeletingCommentId(commentId)
    setCommentMutationError('')
    setCommentSuccess('')
    try {
      await api.delete(`/comments/${commentId}`)
      setComments((current) => current.filter((item) => getId(item) !== commentId))
      setCommentPagination((current) => ({
        ...current,
        totalItems: Math.max(0, current.totalItems - 1),
      }))
      if (comments.length === 1 && commentPage > 1) setCommentPage((current) => current - 1)
      setCommentSuccess('Comment deleted.')
    } catch (requestError) {
      setCommentMutationError(getErrorMessage(requestError, 'Could not delete this comment.'))
    } finally {
      setDeletingCommentId('')
    }
  }

  return (
    <>
      <Link to="/tasks" className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-indigo-600"><ArrowLeft size={16} /> Back to tasks</Link>
      {loading ? <LoadingState label="Loading task..." /> : error && !task ? <ErrorNotice message={error} /> : task ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.75fr)]">
          <section>
            <ErrorNotice message={error} onDismiss={() => setError('')} />
            <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 sm:p-7">
              <div className="mb-5 flex flex-wrap items-center gap-2">
                <StatusBadge status={task.status} />
                <StatusBadge status={task.priority} />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{task.title}</h1>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-slate-600">{task.description || 'No description provided.'}</p>
              <div className="mt-7 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><UserRound size={17} /></span>
                  <span><span className="block text-xs text-slate-400">Assigned to</span><span className="text-sm font-semibold text-slate-700">{task.assignedTo?.name || 'Unassigned'}</span></span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600"><CalendarDays size={17} /></span>
                  <span><span className="block text-xs text-slate-400">Due date</span><span className="text-sm font-semibold text-slate-700">{formatDate(task.dueDate)}</span></span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><CheckCircle2 size={17} /></span>
                  <span><span className="block text-xs text-slate-400">Created by</span><span className="text-sm font-semibold text-slate-700">{task.createdBy?.name || 'Team member'}</span></span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-50 text-violet-600"><MessageSquare size={17} /></span>
                  <span><span className="block text-xs text-slate-400">Created</span><span className="text-sm font-semibold text-slate-700">{formatDate(task.createdAt)}</span></span>
                </div>
              </div>
            </article>

            <section className="mt-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 sm:p-7">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-slate-900">Discussion</h2>
                  <p className="mt-0.5 text-xs text-slate-400">{commentPagination.totalItems} comment{commentPagination.totalItems === 1 ? '' : 's'}</p>
                </div>
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><MessageSquare size={18} /></span>
              </div>
              <form onSubmit={searchComments} className="mb-5 flex flex-wrap items-end gap-2">
                <Field
                  label="Search comments"
                  type="search"
                  value={commentSearchDraft}
                  onChange={(event) => setCommentSearchDraft(event.target.value)}
                  maxLength={100}
                  placeholder="Find a comment"
                  className="min-w-48 flex-1"
                />
                <Button type="submit" variant="secondary">Search</Button>
                {commentSearch && <Button type="button" variant="ghost" onClick={() => {
                  setCommentSearchDraft('')
                  setCommentSearch('')
                  setCommentPage(1)
                }}>Clear</Button>}
              </form>
              <ErrorNotice message={commentMutationError} onDismiss={() => setCommentMutationError('')} />
              {commentSuccess && <p className="mb-4 text-sm text-emerald-700" role="status">{commentSuccess}</p>}
              {commentsLoading ? <LoadingState label="Loading comments..." /> : commentsError ? (
                <RetryState title="Comments could not be loaded" message={commentsError} onRetry={reloadComments} />
              ) : comments.length ? (
                <div className="mb-6 space-y-5">
                  {comments.map((comment) => (
                    <article key={getId(comment)} className="flex gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">{initials(comment.author?.name)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-semibold text-slate-800">{comment.author?.name || 'Team member'}</span>
                          <span className="text-xs text-slate-400">{comment.createdAt ? new Date(comment.createdAt).toLocaleString() : ''}</span>
                        </div>
                        {editingCommentId === getId(comment) ? (
                          <div className="mt-2">
                            <TextAreaField
                              aria-label="Edit comment"
                              value={editContent}
                              onChange={(event) => setEditContent(event.target.value)}
                              rows={3}
                              maxLength={2000}
                              required
                              autoFocus
                            />
                            <div className="mt-2 flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={cancelEditing}
                                disabled={savingCommentId === getId(comment)}
                              >
                                <X size={15} /> Cancel
                              </Button>
                              <Button
                                type="button"
                                onClick={() => saveComment(comment)}
                                disabled={savingCommentId === getId(comment) || !editContent.trim()}
                              >
                                <Check size={15} /> {savingCommentId === getId(comment) ? 'Saving...' : 'Save'}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">{comment.content}</p>
                            {(getId(comment.author) === currentUserId || isTeamOwner) && (
                              <div className="mt-2 flex gap-2">
                                {getId(comment.author) === currentUserId && (
                                  <button
                                    type="button"
                                    onClick={() => startEditing(comment)}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
                                    aria-label="Edit comment"
                                  >
                                    <Edit3 size={13} /> Edit
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => deleteComment(comment)}
                                  disabled={Boolean(deletingCommentId)}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                                  aria-label={deletingCommentId === getId(comment) ? 'Deleting comment' : 'Delete comment'}
                                >
                                  <Trash2 size={13} /> {deletingCommentId === getId(comment) ? 'Deleting...' : 'Delete'}
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="mb-5"><EmptyState icon={MessageSquare} title={commentSearch ? 'No matching comments' : 'No comments yet'} description={commentSearch ? 'Try another search or clear the filter.' : 'Start the conversation with your team.'} /></div>
              )}
              {!commentsLoading && !commentsError && (
                <PaginationControls
                  currentPage={commentPagination.currentPage}
                  totalPages={commentPagination.totalPages}
                  totalItems={commentPagination.totalItems}
                  itemLabel="comments"
                  onPageChange={setCommentPage}
                />
              )}
              <form onSubmit={addComment} className="border-t border-slate-100 pt-5">
                <TextAreaField aria-label="Write a comment" placeholder="Share an update or ask a question..." value={commentText} onChange={(event) => setCommentText(event.target.value)} rows={3} maxLength={2000} required />
                <div className="mt-3 flex justify-end">
                  <Button type="submit" disabled={posting || !commentText.trim()}>{posting ? 'Posting...' : 'Post comment'} <Send size={15} /></Button>
                </div>
              </form>
            </section>
          </section>

          <aside className="space-y-5">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
              <h2 className="font-bold text-slate-900">Task information</h2>
              <div className="mt-4 space-y-4">
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-400">Status</p>
                  <StatusBadge status={task.status} />
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-400">Priority</p>
                  <StatusBadge status={task.priority} />
                </div>
                <div className="border-t border-slate-100 pt-4">
                  <p className="text-xs text-slate-400">Last updated</p>
                  <p className="mt-1 text-sm font-semibold text-slate-700">{formatDate(task.updatedAt)}</p>
                </div>
              </div>
            </div>
            <div className="rounded-2xl bg-indigo-600 p-5 text-white shadow-lg shadow-indigo-200">
              <p className="text-sm font-semibold">Keep the work moving</p>
              <p className="mt-1.5 text-sm leading-6 text-indigo-100">Use the task list to update priority, status, or ownership as plans change.</p>
              <Link to="/tasks" className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-white hover:text-indigo-100">Go to tasks <ArrowLeft size={15} className="rotate-180" /></Link>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  )
}

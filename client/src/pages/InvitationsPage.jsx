import { useCallback, useEffect, useState } from 'react'
import { Check, Mail, X } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button, EmptyState, ErrorNotice, LoadingState, PageHeader, RetryState } from '../components/ui'
import api from '../services/api'
import { formatDate, getErrorMessage } from '../utils/data'

export default function InvitationsPage() {
  const { invitationId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [invitations, setInvitations] = useState([])
  const [selectedInvitation, setSelectedInvitation] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [busyAction, setBusyAction] = useState('')

  const loadInvitations = useCallback(async () => {
    try {
      const { data } = await api.get('/invitations')
      setError('')
      setInvitations(data.invitations || [])
      if (invitationId) {
        try {
          const statusResponse = await api.get(`/invitations/${invitationId}`)
          setSelectedInvitation(statusResponse.data.invitation)
        } catch (requestError) {
          setSelectedInvitation(null)
          setActionError(getErrorMessage(requestError, 'This invitation is unavailable.'))
        }
      } else {
        setSelectedInvitation(null)
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not load your invitations.'))
    } finally {
      setLoading(false)
    }
  }, [invitationId])

  useEffect(() => {
    let active = true
    const statusRequest = invitationId
      ? api.get(`/invitations/${invitationId}`).catch((requestError) => ({ error: requestError }))
      : Promise.resolve(null)

    Promise.all([api.get('/invitations'), statusRequest])
      .then(([listResponse, statusResponse]) => {
        if (!active) return
        setError('')
        setInvitations(listResponse.data.invitations || [])
        if (statusResponse?.error) {
          setSelectedInvitation(null)
          setActionError(getErrorMessage(statusResponse.error, 'This invitation is unavailable.'))
        } else {
          setSelectedInvitation(statusResponse?.data.invitation || null)
          setActionError('')
        }
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError, 'Could not load your invitations.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [invitationId])

  async function respond(action, targetId) {
    setBusyAction(`${targetId}:${action}`)
    setActionError('')
    setActionMessage('')
    const token = new URLSearchParams(location.hash.slice(1)).get('token')
    try {
      const { data } = await api.post(
        `/invitations/${targetId}/${action}`,
        token ? { token } : {},
      )
      setActionMessage(data.message)
      if (targetId === invitationId) {
        setSelectedInvitation(data.invitation)
      }
      await loadInvitations()
      if (invitationId) navigate('/invitations', { replace: true })
    } catch (requestError) {
      setActionError(getErrorMessage(requestError, 'Could not update this invitation.'))
    } finally {
      setBusyAction('')
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="COLLABORATION"
        title="Invitations"
        description="Review invitations to join a TeamSync team."
      />
      {actionMessage && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{actionMessage}</p>}
      <ErrorNotice message={actionError} onDismiss={() => setActionError('')} />
      {loading ? <LoadingState label="Loading your invitations..." /> : error ? (
        <RetryState
          title="Invitations could not be loaded"
          message={error}
          onRetry={() => {
            setLoading(true)
            loadInvitations()
          }}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 sm:p-6">
            <h2 className="mb-4 text-lg font-bold text-slate-900">Pending invitations</h2>
            {invitations.length ? (
              <div className="space-y-3">
                {invitations.map((invitation) => (
                  <article key={invitation.id} className="rounded-xl border border-slate-100 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><Mail size={18} /></span>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-slate-900">{invitation.team?.name || 'Team invitation'}</h3>
                        <p className="mt-1 text-sm text-slate-600">
                          Invited by {invitation.inviter?.name || 'a team owner'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">Expires {formatDate(invitation.expiresAt)}</p>
                      </div>
                      <div className="flex gap-2 sm:shrink-0">
                        <Button
                          onClick={() => respond('accept', invitation.id)}
                          disabled={Boolean(busyAction)}
                        >
                          <Check size={15} /> {busyAction === `${invitation.id}:accept` ? 'Accepting...' : 'Accept'}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => respond('reject', invitation.id)}
                          disabled={Boolean(busyAction)}
                        >
                          <X size={15} /> {busyAction === `${invitation.id}:reject` ? 'Declining...' : 'Decline'}
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Mail}
                title="No pending invitations"
                description="When a team owner invites you, the invitation will appear here."
              />
            )}
          </section>

          {invitationId && (
            <aside className="h-fit rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5 sm:p-6">
              <h2 className="text-lg font-bold text-slate-900">Invitation link</h2>
              {selectedInvitation ? (
                <>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {selectedInvitation.team?.name
                      ? `Invitation to join ${selectedInvitation.team.name}.`
                      : 'Review the invitation from your pending list.'}
                  </p>
                  <p className="mt-3 text-sm font-medium text-slate-700">Status: {selectedInvitation.status}</p>
                  {selectedInvitation.status === 'pending' && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        onClick={() => respond('accept', invitationId)}
                        disabled={Boolean(busyAction)}
                      >
                        <Check size={15} /> Accept invitation
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => respond('reject', invitationId)}
                        disabled={Boolean(busyAction)}
                      >
                        <X size={15} /> Decline
                      </Button>
                    </div>
                  )}
                  {selectedInvitation.status !== 'pending' && (
                    <p className="mt-3 text-sm text-slate-600">This invitation can no longer be changed.</p>
                  )}
                </>
              ) : (
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  This invitation may be expired, already used, or addressed to another account.
                </p>
              )}
            </aside>
          )}
        </div>
      )}
    </>
  )
}

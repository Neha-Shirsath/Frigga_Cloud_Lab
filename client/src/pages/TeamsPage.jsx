import { useCallback, useEffect, useState } from 'react'
import { ArrowRightLeft, ArrowUpRight, Crown, Edit3, Mail, Plus, Search, Trash2, UserPlus, UsersRound, X } from 'lucide-react'
import { Button, EmptyState, ErrorNotice, Field, LoadingState, Modal, PageHeader, PaginationControls, RetryState, SelectField, TextAreaField } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import api from '../services/api'
import { getErrorMessage, getId, initials } from '../utils/data'

async function fetchTeams() {
  const { data } = await api.get('/teams')
  return data.teams || []
}

export default function TeamsPage() {
  const { user } = useAuth()
  const [teams, setTeams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [activeTeam, setActiveTeam] = useState(null)
  const [editingTeam, setEditingTeam] = useState(false)
  const [teamEditValues, setTeamEditValues] = useState({ name: '', description: '' })
  const [teamEditError, setTeamEditError] = useState('')
  const [teamEditBusy, setTeamEditBusy] = useState(false)
  const [teamDeleteError, setTeamDeleteError] = useState('')
  const [teamDeleteBusy, setTeamDeleteBusy] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchPagination, setSearchPagination] = useState(null)
  const [searchPage, setSearchPage] = useState(1)
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [inviteBusyId, setInviteBusyId] = useState('')
  const [inviteMessage, setInviteMessage] = useState('')
  const [teamInvitations, setTeamInvitations] = useState([])
  const [invitationsLoading, setInvitationsLoading] = useState(false)
  const [invitationError, setInvitationError] = useState('')
  const [cancelingInvitationId, setCancelingInvitationId] = useState('')
  const [ownershipCandidates, setOwnershipCandidates] = useState([])
  const [ownershipCandidatesLoading, setOwnershipCandidatesLoading] = useState(false)
  const [ownershipCandidatesError, setOwnershipCandidatesError] = useState('')
  const [selectedNewOwnerId, setSelectedNewOwnerId] = useState('')
  const [ownershipBusy, setOwnershipBusy] = useState(false)
  const [ownershipError, setOwnershipError] = useState('')
  const [ownershipMessage, setOwnershipMessage] = useState('')
  const [memberError, setMemberError] = useState('')
  const [memberBusy, setMemberBusy] = useState(false)

  const loadTeams = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setTeams(await fetchTeams())
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not load teams.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    fetchTeams()
      .then((teams) => {
        if (active) setTeams(teams)
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError, 'Could not load teams.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  async function createTeam(event) {
    event.preventDefault()
    setSaving(true)
    setFormError('')
    try {
      await api.post('/teams', { name: teamName.trim(), description: description.trim() })
      setTeamName('')
      setDescription('')
      setCreateOpen(false)
      await loadTeams()
    } catch (requestError) {
      setFormError(getErrorMessage(requestError, 'Could not create this team.'))
    } finally {
      setSaving(false)
    }
  }

  async function openTeam(teamId) {
    setMemberError('')
    setTeamDeleteError('')
    setSearchTerm('')
    setSearchResults([])
    setSearchPagination(null)
    setInviteMessage('')
    setOwnershipCandidates([])
    setSelectedNewOwnerId('')
    setOwnershipCandidatesError('')
    setOwnershipError('')
    setOwnershipMessage('')
    try {
      const { data } = await api.get(`/teams/${teamId}`)
      setActiveTeam(data.team)
      setEditingTeam(false)
      if (getId(data.team.owner) === getId(user)) {
        await Promise.all([
          loadTeamInvitations(teamId),
          loadOwnershipCandidates(teamId),
        ])
      } else {
        setTeamInvitations([])
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not load team details.'))
    }
  }

  async function loadTeamInvitations(teamId) {
    setInvitationsLoading(true)
    setInvitationError('')
    try {
      const { data } = await api.get(`/teams/${teamId}/invitations`)
      setTeamInvitations(data.invitations || [])
    } catch (requestError) {
      setInvitationError(getErrorMessage(requestError, 'Could not load pending invitations.'))
    } finally {
      setInvitationsLoading(false)
    }
  }

  async function loadOwnershipCandidates(teamId) {
    setOwnershipCandidatesLoading(true)
    setOwnershipCandidatesError('')
    try {
      const { data } = await api.get(`/teams/${teamId}/ownership-candidates`)
      setOwnershipCandidates(data.candidates || [])
    } catch (requestError) {
      setOwnershipCandidatesError(getErrorMessage(requestError, 'Could not load eligible new owners.'))
    } finally {
      setOwnershipCandidatesLoading(false)
    }
  }

  async function transferTeamOwnership() {
    const newOwner = ownershipCandidates.find((candidate) => candidate.id === selectedNewOwnerId)
    if (!activeTeam || !newOwner) {
      setOwnershipError('Select an eligible team member before transferring ownership.')
      return
    }
    if (!window.confirm(
      `Transfer "${activeTeam.name}" to ${newOwner.name} (${newOwner.email})? You will remain a team member but lose owner permissions.`,
    )) {
      return
    }

    setOwnershipBusy(true)
    setOwnershipError('')
    setOwnershipMessage('')
    try {
      const { data } = await api.patch(`/teams/${getId(activeTeam)}/ownership`, {
        newOwnerId: newOwner.id,
        confirmation: true,
      })
      setActiveTeam(data.team)
      setTeams((current) => current.map((team) => (
        getId(team) === getId(data.team) ? data.team : team
      )))
      setOwnershipMessage(`Ownership transferred to ${newOwner.name}. You remain a team member.`)
      setSelectedNewOwnerId('')
    } catch (requestError) {
      setOwnershipError(getErrorMessage(requestError, 'Could not transfer team ownership.'))
    } finally {
      setOwnershipBusy(false)
    }
  }

  async function searchUsers(event, page = 1) {
    event?.preventDefault()
    const query = searchTerm.trim()
    if (query.length < 2) {
      setSearchError('Enter at least two characters to search.')
      setSearchResults([])
      setSearchPagination(null)
      return
    }

    setSearchLoading(true)
    setSearchError('')
    setInviteMessage('')
    try {
      const { data } = await api.get(
        `/users/teams/${getId(activeTeam)}/search?q=${encodeURIComponent(query)}&page=${page}&limit=10`,
      )
      setSearchResults(data.data || [])
      setSearchPagination(data)
      setSearchPage(page)
    } catch (requestError) {
      setSearchError(getErrorMessage(requestError, 'Could not search for users.'))
      setSearchResults([])
      setSearchPagination(null)
    } finally {
      setSearchLoading(false)
    }
  }

  async function inviteUser(invitee) {
    setInviteBusyId(invitee.id)
    setSearchError('')
    setInviteMessage('')
    try {
      await api.post(`/teams/${getId(activeTeam)}/invitations`, { email: invitee.email })
      setInviteMessage(`Invitation sent to ${invitee.email}.`)
      setSearchResults((current) => current.filter((candidate) => candidate.id !== invitee.id))
      await loadTeamInvitations(getId(activeTeam))
    } catch (requestError) {
      setSearchError(getErrorMessage(requestError, 'Could not send this invitation.'))
    } finally {
      setInviteBusyId('')
    }
  }

  async function cancelInvitation(invitationId) {
    setCancelingInvitationId(invitationId)
    setInvitationError('')
    try {
      await api.delete(`/teams/${getId(activeTeam)}/invitations/${invitationId}`)
      setTeamInvitations((current) => current.filter((invitation) => invitation.id !== invitationId))
    } catch (requestError) {
      setInvitationError(getErrorMessage(requestError, 'Could not cancel this invitation.'))
    } finally {
      setCancelingInvitationId('')
    }
  }

  function startEditingTeam() {
    setTeamEditValues({
      name: activeTeam.name || '',
      description: activeTeam.description || '',
    })
    setTeamEditError('')
    setEditingTeam(true)
  }

  async function updateTeam(event) {
    event.preventDefault()
    setTeamEditBusy(true)
    setTeamEditError('')
    try {
      const { data } = await api.patch(`/teams/${getId(activeTeam)}`, {
        name: teamEditValues.name.trim(),
        description: teamEditValues.description.trim(),
      })
      setActiveTeam(data.team)
      setTeams((current) => current.map((team) => getId(team) === getId(data.team) ? data.team : team))
      setEditingTeam(false)
    } catch (requestError) {
      setTeamEditError(getErrorMessage(requestError, 'Could not update this team.'))
    } finally {
      setTeamEditBusy(false)
    }
  }

  async function deleteTeam() {
    if (!activeTeam) return
    const teamId = getId(activeTeam)
    if (!window.confirm(`Delete "${activeTeam.name}" and all of its tasks, comments, invitations, and notifications? This cannot be undone.`)) return

    setTeamDeleteBusy(true)
    setTeamDeleteError('')
    try {
      await api.delete(`/teams/${teamId}`)
      setTeams((current) => current.filter((team) => getId(team) !== teamId))
      setActiveTeam(null)
    } catch (requestError) {
      setTeamDeleteError(getErrorMessage(requestError, 'Could not delete this team.'))
    } finally {
      setTeamDeleteBusy(false)
    }
  }

  async function removeMember(id) {
    setMemberBusy(true)
    setMemberError('')
    try {
      const { data } = await api.delete(`/teams/${getId(activeTeam)}/members/${id}`)
      setActiveTeam(data.team)
      await loadTeams()
    } catch (requestError) {
      setMemberError(getErrorMessage(requestError, 'Could not remove this member.'))
    } finally {
      setMemberBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="COLLABORATION"
        title="Teams"
        description="Bring the right people together around shared work."
        actions={<Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Create team</Button>}
      />
      <ErrorNotice message={teams.length ? error : ''} onDismiss={() => setError('')} />
      {loading ? <LoadingState label="Loading your teams..." /> : error && !teams.length ? (
        <RetryState title="Teams could not be loaded" message={error} onRetry={loadTeams} />
      ) : teams.length ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((team) => (
            <article key={getId(team)} className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md sm:p-6">
              <div className="mb-5 flex items-start justify-between">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-lg font-bold text-indigo-700">{team.name?.slice(0, 1).toUpperCase() || 'T'}</span>
                <button onClick={() => openTeam(getId(team))} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600" aria-label={`View ${team.name} details`}><ArrowUpRight size={18} /></button>
              </div>
              <h2 className="text-lg font-bold text-slate-900">{team.name}</h2>
              <p className="mt-1.5 min-h-10 text-sm leading-5 text-slate-500">{team.description || 'A shared space for team collaboration.'}</p>
              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                <div className="flex -space-x-2">
                  {(team.members || []).slice(0, 4).map((member, index) => (
                    <span key={getId(member) || index} title={member.name || member.email} className={`grid h-8 w-8 place-items-center rounded-full border-2 border-white text-[10px] font-bold ${index % 2 ? 'bg-violet-100 text-violet-700' : 'bg-indigo-100 text-indigo-700'}`}>{initials(member.name || member.email)}</span>
                  ))}
                  {!team.members?.length && <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-slate-400"><UsersRound size={15} /></span>}
                </div>
                <span className="text-xs font-medium text-slate-500">{team.members?.length || 0} member{team.members?.length === 1 ? '' : 's'}</span>
              </div>
              <button onClick={() => openTeam(getId(team))} className="mt-4 w-full rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-indigo-50 hover:text-indigo-700">View team</button>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState icon={UsersRound} title="No teams to show" description="Create your first team and invite the people you work with." action={<Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Create team</Button>} />
      )}

      {createOpen && (
        <Modal title="Create a team" description="Give your workspace a name and a little context." onClose={() => setCreateOpen(false)}>
          <form className="space-y-4" onSubmit={createTeam}>
            <ErrorNotice message={formError} onDismiss={() => setFormError('')} />
            <Field label="Team name" value={teamName} onChange={(event) => setTeamName(event.target.value)} placeholder="e.g. Product team" maxLength={100} required autoFocus />
            <TextAreaField
              label="Description"
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What is this team working on?"
            />
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Creating...' : 'Create team'}</Button>
            </div>
          </form>
        </Modal>
      )}

      {activeTeam && (
        <Modal
          title={editingTeam ? 'Edit team details' : activeTeam.name}
          description={editingTeam ? 'Update your team name or description.' : activeTeam.description || 'Team details and membership'}
          onClose={() => setActiveTeam(null)}
          size="max-w-2xl"
        >
          {editingTeam ? (
            <form onSubmit={updateTeam} className="space-y-4">
              <ErrorNotice message={teamEditError} onDismiss={() => setTeamEditError('')} />
              <Field
                label="Team name"
                value={teamEditValues.name}
                onChange={(event) => setTeamEditValues((current) => ({ ...current, name: event.target.value }))}
                maxLength={100}
                required
                autoFocus
              />
              <TextAreaField
                label="Description"
                rows={3}
                maxLength={1000}
                value={teamEditValues.description}
                onChange={(event) => setTeamEditValues((current) => ({ ...current, description: event.target.value }))}
              />
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button variant="secondary" onClick={() => setEditingTeam(false)}>Cancel</Button>
                <Button type="submit" disabled={teamEditBusy}>{teamEditBusy ? 'Saving...' : 'Save changes'}</Button>
              </div>
            </form>
          ) : (
            <>
          <ErrorNotice message={teamDeleteError} onDismiss={() => setTeamDeleteError('')} />
          <ErrorNotice message={memberError} onDismiss={() => setMemberError('')} />
          <ErrorNotice message={invitationError} onDismiss={() => setInvitationError('')} />
          {ownershipMessage && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{ownershipMessage}</p>}
          {getId(activeTeam.owner) === getId(user) && (
            <div className="mb-4 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={startEditingTeam}><Edit3 size={15} /> Edit details</Button>
              <Button variant="danger" onClick={deleteTeam} disabled={teamDeleteBusy}>
                <Trash2 size={15} /> {teamDeleteBusy ? 'Deleting...' : 'Delete team'}
              </Button>
            </div>
          )}
          <div className="mb-5 flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3">
            <span className="text-sm font-medium text-slate-600">Team members</span>
            <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-500 shadow-sm">{activeTeam.members?.length || 0}</span>
          </div>
          <div className="scrollbar-thin max-h-64 space-y-2 overflow-auto">
            {(activeTeam.members || []).map((member) => {
              const isOwner = getId(activeTeam.owner) === getId(member)
              const canManageMembers = getId(activeTeam.owner) === getId(user)
              return (
                <div key={getId(member)} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">{initials(member.name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800">{member.name || 'Team member'} {isOwner && <span className="ml-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-600">Owner</span>}</span>
                    <span className="block truncate text-xs text-slate-400">{member.email}</span>
                  </span>
                  {canManageMembers && !isOwner && (
                    <button disabled={memberBusy} onClick={() => removeMember(getId(member))} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50" aria-label={`Remove ${member.name || 'member'}`}>
                      <X size={16} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          {getId(activeTeam.owner) === getId(user) && (
            <section className="mt-5 space-y-5 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
              <div>
                <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <UserPlus size={16} className="text-indigo-600" /> Invite a team member
                </div>
                <p className="mb-3 text-xs leading-5 text-slate-500">
                  Search verified TeamSync users by name or email. They will receive an invitation by email.
                </p>
                <form onSubmit={searchUsers} className="flex flex-col gap-2 sm:flex-row">
                  <Field
                    aria-label="Search users by name or email"
                    placeholder="Name or email"
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    className="flex-1"
                    minLength={2}
                  />
                  <Button type="submit" disabled={searchLoading || searchTerm.trim().length < 2}>
                    <Search size={15} /> {searchLoading ? 'Searching...' : 'Search'}
                  </Button>
                </form>
                <ErrorNotice message={searchError} onDismiss={() => setSearchError('')} />
                {inviteMessage && <p className="mt-3 text-sm text-emerald-700" role="status">{inviteMessage}</p>}
                {searchLoading ? <LoadingState label="Searching users..." /> : searchResults.length ? (
                  <div className="mt-3 space-y-2">
                    {searchResults.map((invitee) => (
                      <div key={invitee.id} className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-white p-3 sm:flex-row sm:items-center">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">{initials(invitee.name)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-800">{invitee.name}</span>
                          <span className="block truncate text-xs text-slate-500">{invitee.email}</span>
                        </span>
                        <Button
                          onClick={() => inviteUser(invitee)}
                          disabled={Boolean(inviteBusyId)}
                          className="shrink-0"
                        >
                          <Mail size={15} /> {inviteBusyId === invitee.id ? 'Sending...' : 'Invite'}
                        </Button>
                      </div>
                    ))}
                    {searchPagination && searchPagination.totalPages > 1 && (
                      <PaginationControls
                        currentPage={searchPage}
                        totalPages={searchPagination.totalPages}
                        totalItems={searchPagination.totalItems}
                        itemLabel="users"
                        onPageChange={(page) => searchUsers(null, page)}
                      />
                    )}
                  </div>
                ) : searchPagination ? (
                  <p className="mt-3 rounded-lg bg-white px-3 py-4 text-center text-sm text-slate-500">No eligible users found.</p>
                ) : null}
              </div>

              <div className="border-t border-indigo-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-slate-800">Pending invitations</h3>
                {invitationsLoading ? <LoadingState label="Loading invitations..." /> : teamInvitations.length ? (
                  <div className="space-y-2">
                    {teamInvitations.map((invitation) => (
                      <div key={invitation.id} className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-white p-3 sm:flex-row sm:items-center">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-600"><Mail size={16} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-800">{invitation.email}</span>
                          <span className="block text-xs text-slate-500">Expires {new Date(invitation.expiresAt).toLocaleDateString()}</span>
                        </span>
                        <Button
                          variant="secondary"
                          className="shrink-0"
                          onClick={() => cancelInvitation(invitation.id)}
                          disabled={Boolean(cancelingInvitationId)}
                        >
                          <X size={15} /> {cancelingInvitationId === invitation.id ? 'Cancelling...' : 'Cancel'}
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-white px-3 py-4 text-center text-sm text-slate-500">No pending invitations.</p>
                )}
              </div>

              <div className="border-t border-indigo-100 pt-4">
                <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <Crown size={16} className="text-indigo-600" /> Transfer team ownership
                </h3>
                <p className="mb-3 text-xs leading-5 text-slate-500">
                  Choose an active team member with a verified email. You will remain a member but lose owner permissions.
                </p>
                <ErrorNotice message={ownershipCandidatesError} onDismiss={() => setOwnershipCandidatesError('')} />
                <ErrorNotice message={ownershipError} onDismiss={() => setOwnershipError('')} />
                {ownershipCandidatesLoading ? <LoadingState label="Loading eligible members..." /> : ownershipCandidates.length ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <SelectField
                      label="New team owner"
                      value={selectedNewOwnerId}
                      onChange={(event) => setSelectedNewOwnerId(event.target.value)}
                      className="flex-1"
                    >
                      <option value="">Select a verified member</option>
                      {ownershipCandidates.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name} ({candidate.email})
                        </option>
                      ))}
                    </SelectField>
                    <Button
                      onClick={transferTeamOwnership}
                      disabled={ownershipBusy || !selectedNewOwnerId}
                    >
                      <ArrowRightLeft size={15} />
                      {ownershipBusy ? 'Transferring...' : 'Transfer ownership'}
                    </Button>
                  </div>
                ) : (
                  !ownershipCandidatesError && (
                    <p className="rounded-lg bg-white px-3 py-4 text-center text-sm text-slate-500">
                      No eligible verified team members are available.
                    </p>
                  )
                )}
              </div>
            </section>
          )}
            </>
          )}
        </Modal>
      )}
    </>
  )
}

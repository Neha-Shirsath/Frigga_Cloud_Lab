import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import InvitationsPage from '../pages/InvitationsPage'
import TeamsPage from '../pages/TeamsPage'
import api from '../services/api'
import { renderWithProviders } from './test-utils'

const ownerId = '507f1f77bcf86cd799439011'
const team = {
  _id: '507f1f77bcf86cd799439021',
  name: 'Design team',
  description: 'Product design',
  owner: { _id: ownerId, name: 'Team Owner', email: 'owner@example.test' },
  members: [
    { _id: ownerId, name: 'Team Owner', email: 'owner@example.test' },
    { _id: '507f1f77bcf86cd799439013', name: 'Current Member', email: 'member@example.test' },
  ],
}
const invitation = {
  id: '507f1f77bcf86cd799439031',
  email: 'invitee@example.test',
  team: { id: team._id, name: team.name },
  inviter: { id: ownerId, name: 'Team Owner' },
  status: 'pending',
  expiresAt: '2027-01-01T00:00:00.000Z',
}
const invitee = { id: '507f1f77bcf86cd799439012', name: 'New teammate', email: 'new@example.test' }

describe('team search and invitations', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('searches and invites eligible users, then displays and cancels pending invitations', async () => {
    let pending = [invitation]
    vi.spyOn(api, 'get').mockImplementation((path) => {
      if (path === '/teams') return Promise.resolve({ data: { teams: [team] } })
      if (path === `/teams/${team._id}`) return Promise.resolve({ data: { team } })
      if (path === `/teams/${team._id}/invitations`) {
        return Promise.resolve({ data: { invitations: pending } })
      }
      if (path.startsWith(`/users/teams/${team._id}/search`)) {
        return Promise.resolve({
          data: { data: [invitee], currentPage: 1, totalPages: 1, totalItems: 1 },
        })
      }
      throw new Error(`Unexpected GET ${path}`)
    })
    vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
    vi.spyOn(api, 'delete').mockImplementation((path) => {
      if (path === `/teams/${team._id}/invitations/${invitation.id}`) {
        pending = []
        return Promise.resolve({ data: { success: true } })
      }
      throw new Error(`Unexpected DELETE ${path}`)
    })

    renderWithProviders(<TeamsPage />, {
      route: '/teams',
      user: { id: ownerId, name: 'Team Owner', email: 'owner@example.test' },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'View team' }))
    expect(await screen.findByRole('heading', { name: 'Pending invitations' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search users by name or email'), {
      target: { value: 'new' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('New teammate')).toBeInTheDocument()

    const userRow = screen.getByText('New teammate').closest('div.flex')
    fireEvent.click(within(userRow).getByRole('button', { name: 'Invite' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent to new@example.test.')
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(`/teams/${team._id}/invitations`, {
        email: 'new@example.test',
      })
    })

    expect(await screen.findByText('invitee@example.test')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith(`/teams/${team._id}/invitations/${invitation.id}`)
    })
    expect(await screen.findByText('No pending invitations.')).toBeInTheDocument()
  })

  it('hides invitation management from regular team members', async () => {
    vi.spyOn(api, 'get').mockImplementation((path) => {
      if (path === '/teams') return Promise.resolve({ data: { teams: [team] } })
      if (path === `/teams/${team._id}`) return Promise.resolve({ data: { team } })
      throw new Error(`Unexpected GET ${path}`)
    })
    renderWithProviders(<TeamsPage />, {
      route: '/teams',
      user: { id: team.members[1]._id, name: 'Current Member', email: 'member@example.test' },
    })

    fireEvent.click(await screen.findByRole('button', { name: 'View team' }))
    expect(await screen.findByText('Team members')).toBeInTheDocument()
    expect(screen.queryByText('Invite a team member')).not.toBeInTheDocument()
    expect(screen.queryByText('Pending invitations')).not.toBeInTheDocument()
  })
})

describe('invitation inbox', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('accepts an invitation from the verified recipient inbox and sends an email-link token when present', async () => {
    let status = 'pending'
    vi.spyOn(api, 'get').mockImplementation((path) => {
      if (path === '/invitations') {
        return Promise.resolve({ data: { invitations: status === 'pending' ? [invitation] : [] } })
      }
      if (path === `/invitations/${invitation.id}`) {
        return Promise.resolve({ data: { invitation: { ...invitation, status } } })
      }
      throw new Error(`Unexpected GET ${path}`)
    })
    vi.spyOn(api, 'post').mockImplementation((path) => {
      expect(path).toBe(`/invitations/${invitation.id}/accept`)
      status = 'accepted'
      return Promise.resolve({
        data: { success: true, message: 'Invitation accepted.', invitation: { id: invitation.id, status } },
      })
    })

    renderWithProviders(
      <Routes>
        <Route path="/invitations/:invitationId?" element={<InvitationsPage />} />
      </Routes>,
      {
        route: `/invitations/${invitation.id}#token=secure-invitation-token`,
        user: { id: invitee.id, name: invitee.name, email: invitee.email },
      },
    )

    expect(await screen.findByText('Invitation to join Design team.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(`/invitations/${invitation.id}/accept`, {
        token: 'secure-invitation-token',
      })
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Invitation accepted.')
  })

  it('renders an empty inbox and exposes API failures with retry', async () => {
    vi.spyOn(api, 'get')
      .mockRejectedValueOnce({ response: { data: { message: 'Invitation service unavailable.' } } })
      .mockResolvedValueOnce({ data: { invitations: [] } })
    renderWithProviders(
      <Routes>
        <Route path="/invitations/:invitationId?" element={<InvitationsPage />} />
      </Routes>,
      { route: '/invitations', user: { id: invitee.id, email: invitee.email } },
    )

    expect(await screen.findByRole('heading', { name: 'Invitations could not be loaded' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No pending invitations')).toBeInTheDocument()
  })
})

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TeamsPage from '../pages/TeamsPage'
import api from '../services/api'
import { renderWithProviders } from './test-utils'

const ownerId = '507f1f77bcf86cd799439011'
const memberId = '507f1f77bcf86cd799439012'
const teamId = '507f1f77bcf86cd799439021'
const team = {
  _id: teamId,
  name: 'Design team',
  description: 'Product design',
  owner: { _id: ownerId, name: 'Previous Owner', email: 'previous@example.test' },
  members: [
    { _id: ownerId, name: 'Previous Owner', email: 'previous@example.test' },
    { _id: memberId, name: 'New Owner', email: 'new@example.test' },
  ],
}
const candidate = {
  id: memberId,
  name: 'New Owner',
  email: 'new@example.test',
}

function configureTeamRequests({
  currentTeam = team,
  candidates = [candidate],
  onTransfer = () => Promise.resolve({ data: { team: currentTeam } }),
} = {}) {
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/teams') {
      return Promise.resolve({ data: { teams: [currentTeam] } })
    }
    if (path === `/teams/${teamId}`) {
      return Promise.resolve({ data: { team: currentTeam } })
    }
    if (path === `/teams/${teamId}/invitations`) {
      return Promise.resolve({ data: { invitations: [] } })
    }
    if (path === `/teams/${teamId}/ownership-candidates`) {
      return Promise.resolve({ data: { candidates } })
    }
    throw new Error(`Unexpected GET ${path}`)
  })
  vi.spyOn(api, 'patch').mockImplementation(onTransfer)
  return renderWithProviders(<TeamsPage />, {
    route: '/teams',
    user: {
      id: ownerId,
      name: 'Previous Owner',
      email: 'previous@example.test',
    },
  })
}

async function openTeamDetails() {
  fireEvent.click(await screen.findByRole('button', { name: 'View team' }))
  return screen.findByRole('dialog')
}

describe('team ownership transfer UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('lets the owner choose a verified member, requires confirmation, and updates team permissions', async () => {
    const updatedTeam = {
      ...team,
      owner: team.members[1],
    }
    const confirm = vi.spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
    configureTeamRequests({
      onTransfer: () => Promise.resolve({
        data: {
          message: 'Team ownership transferred successfully. You remain a team member.',
          team: updatedTeam,
        },
      }),
    })

    await openTeamDetails()
    const select = await screen.findByLabelText('New team owner')
    expect(within(select).getByRole('option', { name: 'New Owner (new@example.test)' })).toBeInTheDocument()
    fireEvent.change(select, { target: { value: memberId } })
    const transferButton = screen.getByRole('button', { name: 'Transfer ownership' })

    fireEvent.click(transferButton)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(api.patch).not.toHaveBeenCalled()

    fireEvent.click(transferButton)
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith(`/teams/${teamId}/ownership`, {
        newOwnerId: memberId,
        confirmation: true,
      })
    })
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Ownership transferred to New Owner. You remain a team member.',
    )
    expect(screen.getByText('Previous Owner')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit details' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('New team owner')).not.toBeInTheDocument()
  })

  it('does not show ownership controls to a regular team member', async () => {
    vi.spyOn(api, 'get').mockImplementation((path) => {
      if (path === '/teams') return Promise.resolve({ data: { teams: [team] } })
      if (path === `/teams/${teamId}`) return Promise.resolve({ data: { team } })
      throw new Error(`Unexpected GET ${path}`)
    })
    renderWithProviders(<TeamsPage />, {
      route: '/teams',
      user: { id: memberId, name: 'New Owner', email: 'new@example.test' },
    })

    await openTeamDetails()
    expect(screen.queryByText('Transfer team ownership')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('New team owner')).not.toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalledWith(`/teams/${teamId}/ownership-candidates`)
  })

  it('shows transfer API errors without changing the displayed ownership', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    configureTeamRequests({
      onTransfer: () => Promise.reject({
        response: { status: 409, data: { message: 'Team ownership changed concurrently.' } },
      }),
    })

    await openTeamDetails()
    fireEvent.change(await screen.findByLabelText('New team owner'), {
      target: { value: memberId },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Team ownership changed concurrently.')
    expect(screen.getByText('Previous Owner')).toBeInTheDocument()
  })
})

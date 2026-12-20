import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DashboardPage from '../pages/DashboardPage'
import api from '../services/api'
import { createDeferred, renderWithProviders } from './test-utils'

const summary = {
  totalTeams: 2,
  totalTasks: 3,
  pendingTasks: 1,
  inProgressTasks: 1,
  completedTasks: 1,
  teams: [
    { _id: 'team-1', name: 'Design', memberCount: 2 },
    { _id: 'team-2', name: 'Platform', memberCount: 3 },
  ],
  recentTasks: [
    {
      _id: 'task-1',
      title: 'Review launch plan',
      team: 'team-1',
      status: 'in-progress',
      updatedAt: '2026-03-01T10:00:00.000Z',
      assignedTo: { name: 'Test User' },
    },
  ],
}

describe('dashboard summary', () => {
  beforeEach(() => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { summary } })
  })

  it('renders authorized team statistics and recent tasks from one summary request', async () => {
    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('Review launch plan')).toBeInTheDocument()
    expect(screen.getByText('Design · Test User')).toBeInTheDocument()
    expect(screen.getByText('Platform')).toBeInTheDocument()
    expect(screen.getByText('Total teams')).toBeInTheDocument()
    expect(screen.getByText('Total tasks')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.get).toHaveBeenCalledWith('/dashboard/summary')
  })

  it('renders empty workspace states when the summary has no teams or tasks', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        summary: {
          totalTeams: 0,
          totalTasks: 0,
          pendingTasks: 0,
          inProgressTasks: 0,
          completedTasks: 0,
          teams: [],
          recentTasks: [],
        },
      },
    })
    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('No teams yet')).toBeInTheDocument()
    expect(screen.getByText('No tasks yet')).toBeInTheDocument()
  })

  it('shows loading, error and retry states', async () => {
    const request = createDeferred()
    api.get.mockReset()
    api.get
      .mockReturnValueOnce(request.promise)
      .mockResolvedValueOnce({ data: { summary } })
    renderWithProviders(<DashboardPage />)

    expect(screen.getByText('Gathering your workspace data...')).toBeInTheDocument()
    request.reject({ response: { data: { message: 'Dashboard unavailable.' } } })
    expect(await screen.findByRole('heading', { name: 'Workspace data is unavailable' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Dashboard unavailable.')

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByText('Review launch plan')).toBeInTheDocument())
    expect(api.get).toHaveBeenCalledTimes(2)
  })
})

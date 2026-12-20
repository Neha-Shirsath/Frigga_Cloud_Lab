import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TasksPage from '../pages/TasksPage'
import api from '../services/api'
import { createDeferred, renderWithProviders } from './test-utils'

const ownerId = 'owner-1'
const memberId = 'member-1'
const otherMemberId = 'member-2'
const team = {
  _id: 'team-1',
  name: 'Design team',
  owner: { _id: ownerId, name: 'Team Owner', email: 'owner@example.test' },
  members: [
    { _id: ownerId, name: 'Team Owner', email: 'owner@example.test' },
    { _id: memberId, name: 'Current Member', email: 'member@example.test' },
    { _id: otherMemberId, name: 'Other Member', email: 'other@example.test' },
  ],
}
const ownTask = {
  _id: 'task-1',
  title: 'My task',
  description: 'Task details',
  team: 'team-1',
  createdBy: { _id: memberId, name: 'Current Member' },
  assignedTo: null,
  status: 'todo',
  priority: 'medium',
  dueDate: null,
}
const otherTask = {
  ...ownTask,
  _id: 'task-2',
  title: 'Other task',
  createdBy: { _id: otherMemberId, name: 'Other Member' },
}

function taskResponse(tasks = [ownTask, otherTask], page = 1, totalPages = 1) {
  return {
    data: {
      data: tasks,
      currentPage: page,
      totalPages,
      totalItems: tasks.length,
      limit: 20,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  }
}

function configureTaskPage({
  currentUserId = memberId,
  currentTeam = team,
  tasks = [ownTask, otherTask],
  getTaskResponse,
} = {}) {
  vi.spyOn(api, 'get').mockImplementation((path, config = {}) => {
    if (path === '/teams') {
      return Promise.resolve({ data: { teams: [currentTeam] } })
    }
    if (path.startsWith('/teams/')) {
      return getTaskResponse
        ? getTaskResponse(path, config)
        : Promise.resolve(taskResponse(tasks, config.params?.page || 1))
    }
    throw new Error(`Unexpected GET ${path}`)
  })
  return renderWithProviders(<TasksPage />, {
    route: '/tasks',
    user: { id: currentUserId, name: 'Current User', email: 'current@example.test' },
  })
}

describe('task list permissions and actions', () => {
  beforeEach(() => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
    vi.spyOn(api, 'patch').mockResolvedValue({
      data: { task: { ...ownTask, assignedTo: team.owner } },
    })
    vi.spyOn(api, 'delete').mockResolvedValue({ data: { success: true } })
  })

  it('limits controls by team access and deletion ownership, and offers the team owner as an assignee', async () => {
    configureTaskPage()

    expect(await screen.findByText('My task')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New task' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit My task' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete My task' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Other task' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Other task' })).not.toBeInTheDocument()

    const assignment = screen.getByLabelText('Assign My task')
    const ownerOptions = within(assignment).getAllByRole('option', { name: 'Team Owner' })
    expect(ownerOptions).toHaveLength(1)
    fireEvent.change(assignment, { target: { value: ownerId } })
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/tasks/task-1/assign', { assignedTo: ownerId })
    })

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Delete My task' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/tasks/task-1'))
  })

  it('hides mutations for a user who is not a current team member', async () => {
    configureTaskPage({ currentUserId: 'outsider-1' })

    expect(await screen.findByText('My task')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New task' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit My task' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete My task' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Assign My task')).not.toBeInTheDocument()
  })

  it('allows the team owner to delete tasks created by other members', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    configureTaskPage({ currentUserId: ownerId })

    expect(await screen.findByText('Other task')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Other task' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/tasks/task-2'))
  })

  it('shows server authorization failures for rejected task actions', async () => {
    configureTaskPage()
    api.patch.mockRejectedValueOnce({
      response: { status: 403, data: { message: 'Task access was revoked.' } },
    })

    const assignment = await screen.findByLabelText('Assign My task')
    fireEvent.change(assignment, { target: { value: ownerId } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Task access was revoked.')
  })

  it('creates and edits tasks with success feedback', async () => {
    configureTaskPage()
    vi.spyOn(api, 'post').mockResolvedValue({ data: { task: ownTask } })

    await screen.findByText('My task')
    fireEvent.click(screen.getByRole('button', { name: 'New task' }))
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'New task title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Task created successfully.')
    expect(api.post).toHaveBeenCalledWith('/teams/team-1/tasks', expect.objectContaining({
      title: 'New task title',
    }))

    fireEvent.click(screen.getByRole('button', { name: 'Edit My task' }))
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Updated task title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Task updated successfully.')
    expect(api.patch).toHaveBeenCalledWith('/tasks/task-1', expect.objectContaining({
      title: 'Updated task title',
    }))
  })

  it('requests later pages and applies status filters through query parameters', async () => {
    configureTaskPage({
      getTaskResponse: (_path, config) => Promise.resolve(taskResponse(
        [ownTask],
        config.params?.page || 1,
        2,
      )),
    })

    expect(await screen.findByText('My task')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next tasks page' }))
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/teams/team-1/tasks', expect.objectContaining({
        params: expect.objectContaining({ page: 2 }),
      }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'In progress' }))
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/teams/team-1/tasks', expect.objectContaining({
        params: expect.objectContaining({ page: 1, status: 'in-progress' }),
      }))
    })
  })

  it('shows task loading and API error states, and allows retry', async () => {
    const taskRequest = createDeferred()
    let taskCalls = 0
    configureTaskPage({
      getTaskResponse: () => {
        taskCalls += 1
        return taskCalls === 1
          ? taskRequest.promise
          : Promise.resolve(taskResponse([ownTask]))
      },
    })

    expect(await screen.findByText('Loading team tasks...')).toBeInTheDocument()
    taskRequest.reject({ response: { data: { message: 'Task service unavailable.' } } })
    expect(await screen.findByRole('heading', { name: 'Tasks could not be loaded' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Task service unavailable.')

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('My task')).toBeInTheDocument()
  })
})

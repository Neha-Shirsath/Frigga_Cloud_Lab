import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router-dom'
import TaskDetailsPage from '../pages/TaskDetailsPage'
import api from '../services/api'
import { renderWithProviders } from './test-utils'

const userId = 'user-1'
const ownerId = 'owner-1'
const task = {
  _id: 'task-1',
  title: 'Release planning',
  description: 'Plan next release',
  team: 'team-1',
  createdBy: { _id: userId, name: 'Current User' },
  assignedTo: null,
  status: 'todo',
  priority: 'medium',
}
const team = { _id: 'team-1', owner: ownerId }
const ownComment = {
  _id: 'comment-1',
  content: 'Initial comment',
  author: { _id: userId, name: 'Current User' },
  createdAt: '2025-01-01T10:00:00.000Z',
}
const otherComment = {
  _id: 'comment-2',
  content: 'Another comment',
  author: { _id: 'other-user', name: 'Other User' },
  createdAt: '2025-01-01T11:00:00.000Z',
}

function configurePage(currentUserId = userId, comments = [ownComment, otherComment]) {
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/tasks/task-1') return Promise.resolve({ data: { task } })
    if (path === '/teams/team-1') return Promise.resolve({ data: { team } })
    if (path === '/tasks/task-1/comments') {
      return Promise.resolve({
        data: { data: comments, currentPage: 1, totalPages: 1, totalItems: comments.length },
      })
    }
    throw new Error(`Unexpected GET ${path}`)
  })
  vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
  vi.spyOn(api, 'patch').mockResolvedValue({
    data: { comment: { ...ownComment, content: 'Updated comment' } },
  })
  vi.spyOn(api, 'delete').mockResolvedValue({ data: { success: true } })
  return renderWithProviders(<Routes><Route path="/tasks/:taskId" element={<TaskDetailsPage />} /></Routes>, {
    route: '/tasks/task-1',
    user: { id: currentUserId, name: 'Current User' },
  })
}

describe('task comment mutations', () => {
  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  it('shows edit and delete only for authors, with team owners able to delete', async () => {
    configurePage()
    expect(await screen.findByText('Initial comment')).toBeInTheDocument()
    const ownArticle = screen.getByText('Initial comment').closest('article')
    const otherArticle = screen.getByText('Another comment').closest('article')
    expect(ownArticle).toHaveTextContent('Edit')
    expect(ownArticle).toHaveTextContent('Delete')
    expect(otherArticle).not.toHaveTextContent('Edit')
    expect(otherArticle).not.toHaveTextContent('Delete')
  })

  it('edits an authored comment inline and updates it without reloading the list', async () => {
    configurePage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit comment' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Updated comment' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Comment updated.')
    expect(screen.getByText('Updated comment')).toBeInTheDocument()
    expect(api.patch).toHaveBeenCalledWith('/comments/comment-1', { content: 'Updated comment' })
  })

  it('cancels editing without changing the displayed comment', async () => {
    configurePage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit comment' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Unsaved change' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByText('Initial comment')).toBeInTheDocument()
    expect(api.patch).not.toHaveBeenCalled()
  })

  it('confirms deletion and removes the comment in place', async () => {
    configurePage()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete comment' }))

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/comments/comment-1'))
    expect(screen.queryByText('Initial comment')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Comment deleted.')
  })

  it('keeps the comment when deletion is cancelled', async () => {
    window.confirm.mockReturnValue(false)
    configurePage()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete comment' }))

    expect(screen.getByText('Initial comment')).toBeInTheDocument()
    expect(api.delete).not.toHaveBeenCalled()
  })

  it('allows the team owner to delete but not edit another member comment', async () => {
    configurePage(ownerId)
    const comment = await screen.findByText('Another comment')
    const article = comment.closest('article')
    expect(article).not.toHaveTextContent('Edit')
    expect(article).toHaveTextContent('Delete')
  })

  it('shows authorization errors and disables repeated save submissions while pending', async () => {
    configurePage()
    let resolvePatch
    api.patch.mockImplementationOnce(() => new Promise((resolve) => { resolvePatch = resolve }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit comment' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Updated comment' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled())
    resolvePatch({ data: { comment: { ...ownComment, content: 'Updated comment' } } })
    expect(await screen.findByRole('status')).toHaveTextContent('Comment updated.')
    expect(screen.getByText('Updated comment')).toBeInTheDocument()

    api.patch.mockRejectedValueOnce({
      response: { status: 403, data: { message: 'Only the author can edit this comment.' } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Edit comment' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Another edit' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the author can edit this comment.')
  })

  it('shows loading and empty states', async () => {
    let resolveComments
    const pending = new Promise((resolve) => { resolveComments = resolve })
    vi.spyOn(api, 'get').mockImplementation((path) => {
      if (path === '/tasks/task-1') return Promise.resolve({ data: { task } })
      if (path === '/teams/team-1') return Promise.resolve({ data: { team } })
      if (path === '/tasks/task-1/comments') return pending
      throw new Error(`Unexpected GET ${path}`)
    })
    renderWithProviders(<Routes><Route path="/tasks/:taskId" element={<TaskDetailsPage />} /></Routes>, {
      route: '/tasks/task-1',
      user: { id: userId, name: 'Current User' },
    })
    expect(await screen.findByText('Loading comments...')).toBeInTheDocument()
    resolveComments({
      data: { data: [], currentPage: 1, totalPages: 0, totalItems: 0 },
    })
    expect(await screen.findByText('No comments yet')).toBeInTheDocument()
  })
})

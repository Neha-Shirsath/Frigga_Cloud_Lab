import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ForgotPasswordPage from '../pages/ForgotPasswordPage'
import ResetPasswordPage from '../pages/ResetPasswordPage'
import SettingsPage from '../pages/SettingsPage'
import api from '../services/api'
import { renderWithProviders } from './test-utils'

const user = { id: 'user-1', name: 'Test User', email: 'user@example.test', role: 'member' }

describe('password recovery and change forms', () => {
  afterEach(() => {
    window.location.hash = ''
    window.history.replaceState({}, '', '/')
    vi.restoreAllMocks()
  })

  it('submits a forgot-password request and shows the generic success response', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { message: 'If an account exists for that email, password reset instructions will be sent.' },
    })
    renderWithProviders(<ForgotPasswordPage />, { route: '/forgot-password' })

    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: user.email } })
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))

    expect(await screen.findByRole('status')).toHaveTextContent('If an account exists')
    expect(post).toHaveBeenCalledWith('/auth/forgot-password', { email: user.email })
  })

  it('submits the token from the URL fragment and confirms a successful reset', async () => {
    window.history.replaceState({}, '', '/reset-password#token=reset-token-value')
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
    render(
      <BrowserRouter>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Routes>
      </BrowserRouter>,
    )
    await waitFor(() => expect(window.location.hash).toBe(''))

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password-123' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Your password was reset')
    expect(post).toHaveBeenCalledWith('/auth/reset-password', {
      token: 'reset-token-value',
      newPassword: 'new-password-123',
    })
  })

  it('validates matching passwords before sending a reset request', async () => {
    const post = vi.spyOn(api, 'post')
    window.location.hash = '#token=reset-token-value'
    renderWithProviders(<ResetPasswordPage />, { route: '/reset-password' })

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password-123' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'different-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('passwords do not match')
    expect(post).not.toHaveBeenCalled()
  })

  it('changes the authenticated password and signs out after success', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({ data: { success: true } })
    renderWithProviders(<SettingsPage />, {
      route: '/settings',
      user,
      token: 'current-session-token',
      showLocation: true,
    })

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-password' } })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password-123' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))

    expect(patch).toHaveBeenCalledWith('/auth/change-password', {
      currentPassword: 'old-password',
      newPassword: 'new-password-123',
    })
    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
    })
    expect(sessionStorage.getItem('teamsync_token')).toBeNull()
  })

  it('keeps the user on settings and shows server errors for a rejected password change', async () => {
    vi.spyOn(api, 'patch').mockRejectedValue({
      response: { data: { message: 'Current password is incorrect.' } },
    })
    renderWithProviders(<SettingsPage />, { route: '/settings', user, token: 'current-session-token', showLocation: true })

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrong-password' } })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password-123' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect.')
    expect(screen.getByTestId('current-location')).toHaveTextContent('/settings')
    expect(sessionStorage.getItem('teamsync_token')).toBe('current-session-token')
  })
})

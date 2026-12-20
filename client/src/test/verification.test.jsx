import { render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import VerificationPage from '../pages/VerificationPage'
import api from '../services/api'
import { renderWithProviders } from './test-utils'

function renderVerificationPage() {
  return render(
    <BrowserRouter>
      <Routes>
        <Route path="/verify-email" element={<VerificationPage />} />
      </Routes>
    </BrowserRouter>,
  )
}

describe('email verification page', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/')
    vi.restoreAllMocks()
  })

  it('submits the token from the URL fragment and clears it from the address bar', async () => {
    window.history.replaceState({}, '', '/verify-email#token=verification-token-value')
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { message: 'Email verified successfully. You can now sign in.' },
    })
    renderVerificationPage()

    expect(await screen.findByRole('status')).toHaveTextContent('Email verified successfully')
    await waitFor(() => expect(window.location.hash).toBe(''))
    expect(post).toHaveBeenCalledWith('/auth/verify-email', { token: 'verification-token-value' })
  })

  it('shows a clear failure state when the verification link has expired or was used', async () => {
    window.history.replaceState({}, '', '/verify-email#token=expired-token-value')
    vi.spyOn(api, 'post').mockRejectedValue({
      response: { data: { message: 'This verification link is invalid, expired, or already used.' } },
    })
    renderVerificationPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('invalid, expired, or already used')
    expect(screen.getByText('Sign in with your account to request another verification email.')).toBeInTheDocument()
  })

  it('asks users without a token to return to login for a new verification email', () => {
    window.history.replaceState({}, '', '/verify-email')
    renderWithProviders(<App />, { route: '/verify-email' })

    expect(screen.getByRole('alert')).toHaveTextContent('missing its token')
    expect(screen.getByRole('button', { name: 'Continue to sign in' })).toBeInTheDocument()
  })
})

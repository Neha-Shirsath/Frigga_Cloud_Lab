import { fireEvent, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import { Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import api from '../services/api'
import LoginPage from '../pages/LoginPage'
import RegisterPage from '../pages/RegisterPage'
import { renderWithProviders } from './test-utils'

const user = { id: 'user-1', name: 'Test User', email: 'user@example.test', role: 'member' }

function AuthFormRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/dashboard" element={<h1>Dashboard route</h1>} />
    </Routes>
  )
}

function fillLoginForm() {
  fireEvent.change(screen.getByLabelText('Work email'), { target: { value: user.email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password-123' } })
}

function mockUnauthorizedAdapter() {
  return async (config) => {
    const response = {
      data: { success: false, message: 'Invalid or expired token.' },
      status: 401,
      statusText: 'Unauthorized',
      headers: {},
      config,
    }
    throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, null, response)
  }
}

describe('authentication forms and protected routes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('signs in and navigates to the protected landing page', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { token: 'valid-test-token', user },
    })
    renderWithProviders(<AuthFormRoutes />, {
      route: '/login',
      showLocation: true,
    })

    fillLoginForm()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Dashboard route')).toBeInTheDocument()
    expect(post).toHaveBeenCalledWith('/auth/login', {
      email: user.email,
      password: 'password-123',
    })
    expect(sessionStorage.getItem('teamsync_token')).toBe('valid-test-token')
    expect(screen.getByTestId('current-location')).toHaveTextContent('/dashboard')
  })

  it('shows login failures without navigating away', async () => {
    vi.spyOn(api, 'post').mockRejectedValue({
      response: { data: { message: 'Invalid email or password.' } },
    })
    renderWithProviders(<AuthFormRoutes />, { route: '/login' })

    fillLoginForm()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeInTheDocument()
  })

  it('registers an account and directs the user to verify their email', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, user },
    })
    renderWithProviders(<AuthFormRoutes />, { route: '/register', showLocation: true })

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: user.name } })
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: user.email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
    })
    expect(screen.getByText(/verification instructions will be sent/)).toBeInTheDocument()
    expect(post).toHaveBeenCalledWith('/auth/register', {
      name: user.name,
      email: user.email,
      password: 'password-123',
    })
    expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
  })

  it('shows registration errors on the form', async () => {
    vi.spyOn(api, 'post').mockRejectedValue({
      response: { data: { message: 'Unable to register user at this time.' } },
    })
    renderWithProviders(<AuthFormRoutes />, { route: '/register' })

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: user.name } })
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: user.email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to register user')
  })

  it('offers verification resend after the server rejects an unverified login', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation((path) => {
      if (path === '/auth/login') {
        return Promise.reject({
          response: {
            data: {
              code: 'EMAIL_NOT_VERIFIED',
              message: 'Please verify your email address before signing in.',
            },
          },
        })
      }
      return Promise.resolve({
        data: { message: 'If an account exists and needs verification, verification instructions will be sent.' },
      })
    })
    renderWithProviders(<AuthFormRoutes />, { route: '/login' })

    fillLoginForm()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('button', { name: 'Resend verification email' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))

    expect(await screen.findByText(/If an account exists and needs verification/)).toBeInTheDocument()
    expect(post).toHaveBeenNthCalledWith(2, '/auth/resend-verification', { email: user.email })
  })

  it('redirects unauthenticated visits to protected routes to login', async () => {
    renderWithProviders(<App />, { route: '/tasks', showLocation: true })

    expect(await screen.findByRole('heading', { name: 'Sign in to your workspace' })).toBeInTheDocument()
    expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
  })

  it('clears expired sessions and redirects to login without looping', async () => {
    const originalAdapter = api.defaults.adapter
    api.defaults.adapter = mockUnauthorizedAdapter()
    try {
      renderWithProviders(<App />, {
        route: '/dashboard',
        user,
        token: 'expired-test-token',
        showLocation: true,
      })

      expect(await screen.findByText('Your session has expired. Please sign in again.')).toBeInTheDocument()
      expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
      expect(sessionStorage.getItem('teamsync_token')).toBeNull()
      expect(sessionStorage.getItem('teamsync_user')).toBeNull()
    } finally {
      api.defaults.adapter = originalAdapter
    }
  })

  it('does not clear a session for a public login 401 response', async () => {
    const originalAdapter = api.defaults.adapter
    api.defaults.adapter = mockUnauthorizedAdapter()
    sessionStorage.setItem('teamsync_token', 'existing-test-token')
    try {
      await expect(api.post('/auth/login', { email: user.email, password: 'wrong' })).rejects.toMatchObject({
        response: { status: 401 },
      })
      await waitFor(() => {
        expect(sessionStorage.getItem('teamsync_token')).toBe('existing-test-token')
      })
    } finally {
      api.defaults.adapter = originalAdapter
    }
  })
})

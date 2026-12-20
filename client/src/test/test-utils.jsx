/* eslint-disable react-refresh/only-export-components */
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AuthProvider } from '../context/AuthContext'

function CurrentLocation() {
  const location = useLocation()
  return <output data-testid="current-location">{location.pathname}</output>
}

export function renderWithProviders(ui, {
  route = '/',
  user = null,
  token = null,
  showLocation = false,
} = {}) {
  sessionStorage.clear()
  if (user) sessionStorage.setItem('teamsync_user', JSON.stringify(user))
  if (token) sessionStorage.setItem('teamsync_token', token)

  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        {ui}
        {showLocation && <CurrentLocation />}
      </AuthProvider>
    </MemoryRouter>,
  )
}

export function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

import { createContext, useContext, useMemo, useState } from 'react'
import api from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => sessionStorage.getItem('teamsync_token'))
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('teamsync_user') || 'null')
    } catch {
      return null
    }
  })

  async function login(credentials) {
    const { data } = await api.post('/auth/login', credentials)
    sessionStorage.setItem('teamsync_token', data.token)
    sessionStorage.setItem('teamsync_user', JSON.stringify(data.user))
    setToken(data.token)
    setUser(data.user)
    return data.user
  }

  async function register(details) {
    const { data } = await api.post('/auth/register', details)
    return data
  }

  function logout() {
    sessionStorage.removeItem('teamsync_token')
    sessionStorage.removeItem('teamsync_user')
    setToken(null)
    setUser(null)
  }

  const value = useMemo(() => ({ token, user, login, register, logout }), [token, user])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// This hook is intentionally exported alongside its provider.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider.')
  }
  return context
}

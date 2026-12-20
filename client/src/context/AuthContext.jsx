import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import api, { AUTH_SESSION_EXPIRED_EVENT } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [initialToken] = useState(() => sessionStorage.getItem('teamsync_token'))
  const [token, setToken] = useState(initialToken)
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('teamsync_user') || 'null')
    } catch {
      return null
    }
  })
  const [authLoading, setAuthLoading] = useState(Boolean(initialToken))
  const [authCheckError, setAuthCheckError] = useState('')
  const [sessionExpired, setSessionExpired] = useState(false)

  useLayoutEffect(() => {
    function handleExpiredSession() {
      sessionStorage.removeItem('teamsync_token')
      sessionStorage.removeItem('teamsync_user')
      setToken(null)
      setUser(null)
      setAuthLoading(false)
      setAuthCheckError('')
      setSessionExpired(true)
    }

    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiredSession)
    return () => window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiredSession)
  }, [])

  useEffect(() => {
    if (!initialToken) return undefined

    let active = true
    api.get('/auth/me')
      .then(({ data }) => {
        if (active && sessionStorage.getItem('teamsync_token') === initialToken) {
          setUser(data.user)
          setAuthCheckError('')
        }
      })
      .catch((error) => {
        if (
          active &&
          error.response?.status !== 401 &&
          sessionStorage.getItem('teamsync_token') === initialToken
        ) {
          setAuthCheckError('Unable to verify your session. Check your connection and try again.')
        }
      })
      .finally(() => {
        if (active && sessionStorage.getItem('teamsync_token') === initialToken) {
          setAuthLoading(false)
        }
      })

    return () => { active = false }
  }, [initialToken])

  async function login(credentials) {
    const { data } = await api.post('/auth/login', credentials)
    sessionStorage.setItem('teamsync_token', data.token)
    sessionStorage.setItem('teamsync_user', JSON.stringify(data.user))
    setToken(data.token)
    setUser(data.user)
    setAuthLoading(false)
    setAuthCheckError('')
    setSessionExpired(false)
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
    setAuthLoading(false)
    setAuthCheckError('')
    setSessionExpired(false)
  }

  const retryAuthCheck = useCallback(async () => {
    if (!token) return

    setAuthLoading(true)
    setAuthCheckError('')
    try {
      const { data } = await api.get('/auth/me')
      if (sessionStorage.getItem('teamsync_token') === token) {
        setUser(data.user)
      }
    } catch (error) {
      if (
        error.response?.status !== 401 &&
        sessionStorage.getItem('teamsync_token') === token
      ) {
        setAuthCheckError('Unable to verify your session. Check your connection and try again.')
      }
    } finally {
      if (sessionStorage.getItem('teamsync_token') === token) {
        setAuthLoading(false)
      }
    }
  }, [token])

  const value = useMemo(() => ({
    token,
    user,
    authLoading,
    authCheckError,
    sessionExpired,
    retryAuthCheck,
    login,
    register,
    logout,
  }), [token, user, authLoading, authCheckError, sessionExpired, retryAuthCheck])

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

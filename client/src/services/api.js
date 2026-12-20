import axios from 'axios'

export const AUTH_SESSION_EXPIRED_EVENT = 'teamsync:auth-session-expired'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
})

api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('teamsync_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

function isPublicAuthRequest(url = '') {
  const path = url.split(/[?#]/, 1)[0].replace(/\/+$/, '')
  return path.endsWith('/auth/login') || path.endsWith('/auth/register')
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const headers = error.config?.headers
    const authorization = headers?.get?.('Authorization') ||
      headers?.Authorization ||
      headers?.authorization

    if (
      error.response?.status === 401 &&
      authorization &&
      !isPublicAuthRequest(error.config?.url)
    ) {
      sessionStorage.removeItem('teamsync_token')
      sessionStorage.removeItem('teamsync_user')
      window.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT))
    }

    return Promise.reject(error)
  },
)

export default api

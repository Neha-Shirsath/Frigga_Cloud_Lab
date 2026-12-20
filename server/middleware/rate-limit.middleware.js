const MAX_TRACKED_CLIENTS = 10000
const CLEANUP_INTERVAL_MS = 60 * 1000

function createRateLimiter({ windowMs, max, message }) {
  if (!Number.isInteger(windowMs) || windowMs < 1) {
    throw new TypeError('Rate limit windowMs must be a positive integer.')
  }
  if (!Number.isInteger(max) || max < 1) {
    throw new TypeError('Rate limit max must be a positive integer.')
  }
  if (typeof message !== 'string' || !message.trim()) {
    throw new TypeError('Rate limit message must be a non-empty string.')
  }

  const requestsByClient = new Map()
  const cleanupTimer = setInterval(() => {
    const now = Date.now()
    for (const [clientIp, record] of requestsByClient) {
      if (record.resetAt <= now) {
        requestsByClient.delete(clientIp)
      }
    }
  }, Math.min(windowMs, CLEANUP_INTERVAL_MS))
  cleanupTimer.unref()

  return function rateLimit(req, res, next) {
    const now = Date.now()
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown'
    let record = requestsByClient.get(clientIp)

    if (!record || record.resetAt <= now) {
      if (!record && requestsByClient.size >= MAX_TRACKED_CLIENTS) {
        const oldestClient = requestsByClient.keys().next().value
        if (oldestClient !== undefined) {
          requestsByClient.delete(oldestClient)
        }
      }

      record = { count: 0, resetAt: now + windowMs }
    }

    record.count += 1
    requestsByClient.set(clientIp, record)

    if (record.count > max) {
      const retryAfter = Math.max(1, Math.ceil((record.resetAt - now) / 1000))
      res.set('Retry-After', String(retryAfter))
      return res.status(429).json({
        success: false,
        message,
      })
    }

    return next()
  }
}

const loginRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please try again later.',
})

const registerRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Too many registration attempts. Please try again later.',
})

const passwordResetRequestRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Too many password recovery requests. Please try again later.',
})

const passwordResetRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset attempts. Please try again later.',
})

const verificationEmailRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Too many verification email requests. Please try again later.',
})

const verificationTokenRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many email verification attempts. Please try again later.',
})

const userSearchRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many user search requests. Please try again later.',
})

const invitationCreationRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: 'Too many invitation requests. Please try again later.',
})

const invitationResponseRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many invitation response attempts. Please try again later.',
})

module.exports = {
  createRateLimiter,
  invitationCreationRateLimit,
  invitationResponseRateLimit,
  loginRateLimit,
  passwordResetRateLimit,
  passwordResetRequestRateLimit,
  registerRateLimit,
  verificationEmailRateLimit,
  verificationTokenRateLimit,
  userSearchRateLimit,
}

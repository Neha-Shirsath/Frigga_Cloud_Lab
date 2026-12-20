const jwt = require('jsonwebtoken')
const User = require('../models/User')
const { isValidObjectId } = require('../utils/validation')

async function authenticateToken(req, res, next) {
  const authorization = req.get('Authorization')
  const bearerMatch = authorization?.match(/^Bearer\s+(\S+)$/i)

  if (!bearerMatch) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required.',
    })
  }

  const jwtSecret = process.env.JWT_SECRET
  if (!jwtSecret) {
    console.error('Authentication middleware cannot run: JWT_SECRET is not configured.')
    return res.status(500).json({
      success: false,
      message: 'Authentication is unavailable.',
    })
  }

  let payload
  try {
    payload = jwt.verify(bearerMatch[1], jwtSecret)
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token.',
    })
  }

  if (
    typeof payload !== 'object' ||
    payload === null ||
    typeof payload.sub !== 'string' ||
    !isValidObjectId(payload.sub) ||
    (payload.ver !== undefined && (!Number.isInteger(payload.ver) || payload.ver < 0))
  ) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token.',
    })
  }

  try {
    const user = await User.findById(payload.sub)
    if (
      !user ||
      user.isActive === false ||
      (payload.ver ?? 0) !== (user.authVersion ?? 0)
    ) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token.',
      })
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    }
    return next()
  } catch (error) {
    console.error('Authenticated user lookup failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to authenticate user at this time.',
    })
  }
}

module.exports = authenticateToken

const express = require('express')
const {
  changePassword,
  forgotPassword,
  getCurrentUser,
  login,
  register,
  resendVerification,
  resetPassword,
  verifyEmail,
} = require('../controllers/auth.controller')
const authenticateToken = require('../middleware/auth.middleware')
const {
  loginRateLimit,
  passwordResetRateLimit,
  passwordResetRequestRateLimit,
  registerRateLimit,
  verificationEmailRateLimit,
  verificationTokenRateLimit,
} = require('../middleware/rate-limit.middleware')

const router = express.Router()

router.post('/register', registerRateLimit, register)
router.post('/login', loginRateLimit, login)
router.post('/forgot-password', passwordResetRequestRateLimit, forgotPassword)
router.post('/reset-password', passwordResetRateLimit, resetPassword)
router.post('/verify-email', verificationTokenRateLimit, verifyEmail)
router.post('/resend-verification', verificationEmailRateLimit, resendVerification)
router.patch('/change-password', authenticateToken, changePassword)
router.get('/me', authenticateToken, getCurrentUser)

module.exports = router

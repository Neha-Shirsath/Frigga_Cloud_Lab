const express = require('express')
const { getCurrentUser, login, register } = require('../controllers/auth.controller')
const authenticateToken = require('../middleware/auth.middleware')
const { loginRateLimit, registerRateLimit } = require('../middleware/rate-limit.middleware')

const router = express.Router()

router.post('/register', registerRateLimit, register)
router.post('/login', loginRateLimit, login)
router.get('/me', authenticateToken, getCurrentUser)

module.exports = router

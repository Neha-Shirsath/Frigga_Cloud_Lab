const express = require('express')
const { searchTeamUsers } = require('../controllers/user.controller')
const authenticateToken = require('../middleware/auth.middleware')
const { userSearchRateLimit } = require('../middleware/rate-limit.middleware')

const router = express.Router()

router.get('/teams/:teamId/search', authenticateToken, userSearchRateLimit, searchTeamUsers)

module.exports = router

const express = require('express')
const {
  acceptInvitation,
  getInvitationStatus,
  listMyInvitations,
  rejectInvitation,
} = require('../controllers/invitation.controller')
const authenticateToken = require('../middleware/auth.middleware')
const { invitationResponseRateLimit } = require('../middleware/rate-limit.middleware')

const router = express.Router()

router.get('/', authenticateToken, listMyInvitations)
router.get('/:invitationId', authenticateToken, getInvitationStatus)
router.post('/:invitationId/accept', authenticateToken, invitationResponseRateLimit, acceptInvitation)
router.post('/:invitationId/reject', authenticateToken, invitationResponseRateLimit, rejectInvitation)

module.exports = router

const express = require('express')
const {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeam,
  getTeams,
  getOwnershipCandidates,
  removeTeamMember,
  transferOwnership,
  updateTeam,
} = require('../controllers/team.controller')
const {
  cancelTeamInvitation,
  createInvitation,
  listTeamInvitations,
} = require('../controllers/invitation.controller')
const authenticateToken = require('../middleware/auth.middleware')
const { invitationCreationRateLimit } = require('../middleware/rate-limit.middleware')

const router = express.Router()

router.route('/')
  .post(authenticateToken, createTeam)
  .get(authenticateToken, getTeams)

router.route('/:teamId')
  .get(authenticateToken, getTeam)
  .patch(authenticateToken, updateTeam)
  .delete(authenticateToken, deleteTeam)

router.get('/:teamId/ownership-candidates', authenticateToken, getOwnershipCandidates)
router.patch('/:teamId/ownership', authenticateToken, transferOwnership)
router.post('/:teamId/members', authenticateToken, addTeamMember)
router.delete('/:teamId/members/:memberId', authenticateToken, removeTeamMember)
router.route('/:teamId/invitations')
  .get(authenticateToken, listTeamInvitations)
  .post(authenticateToken, invitationCreationRateLimit, createInvitation)
router.delete('/:teamId/invitations/:invitationId', authenticateToken, cancelTeamInvitation)

module.exports = router

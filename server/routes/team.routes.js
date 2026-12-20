const express = require('express')
const {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeam,
  getTeams,
  removeTeamMember,
  updateTeam,
} = require('../controllers/team.controller')
const authenticateToken = require('../middleware/auth.middleware')

const router = express.Router()

router.route('/')
  .post(authenticateToken, createTeam)
  .get(authenticateToken, getTeams)

router.route('/:teamId')
  .get(authenticateToken, getTeam)
  .patch(authenticateToken, updateTeam)
  .delete(authenticateToken, deleteTeam)

router.post('/:teamId/members', authenticateToken, addTeamMember)
router.delete('/:teamId/members/:memberId', authenticateToken, removeTeamMember)

module.exports = router

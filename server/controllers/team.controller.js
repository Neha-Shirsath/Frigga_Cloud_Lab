const mongoose = require('mongoose')
const Comment = require('../models/Comment')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')
const { createNotification } = require('../services/notification.service')
const { isTransactionUnsupportedError, TRANSACTION_SUPPORT_MESSAGE } = require('../utils/transaction')
const { isValidObjectId } = require('../utils/validation')

const MAX_TEAM_NAME_LENGTH = 100
const MAX_DESCRIPTION_LENGTH = 1000
const POPULATE_TEAM = [
  { path: 'owner', select: 'name email role' },
  { path: 'members', select: 'name email role' },
]

function isTeamOwner(team, userId) {
  return team.owner.toString() === userId
}

function includesMember(team, userId) {
  return team.members.some((memberId) => memberId.toString() === userId)
}

function sendDatabaseError(res, error, action, transactionRequired = false) {
  if (transactionRequired && isTransactionUnsupportedError(error)) {
    console.error(`Team ${action} failed. MongoDB transaction support is unavailable.`, error.name)
    return res.status(503).json({
      success: false,
      code: 'TRANSACTION_SUPPORT_REQUIRED',
      message: TRANSACTION_SUPPORT_MESSAGE,
    })
  }

  console.error(`Team ${action} failed.`, error.name)

  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid team data.',
    })
  }

  return res.status(500).json({
    success: false,
    message: `Unable to ${action} team at this time.`,
  })
}

async function createTeam(req, res) {
  const { name, description = '' } = req.body || {}

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > MAX_TEAM_NAME_LENGTH
  ) {
    return res.status(400).json({
      success: false,
      message: 'Team name is required and must be 100 characters or fewer.',
    })
  }

  if (typeof description !== 'string' || description.trim().length > MAX_DESCRIPTION_LENGTH) {
    return res.status(400).json({
      success: false,
      message: 'Description must be a string of 1000 characters or fewer.',
    })
  }

  try {
    const team = await Team.create({
      name: name.trim(),
      description: description.trim(),
      owner: req.user.id,
      members: [req.user.id],
    })
    await team.populate(POPULATE_TEAM)

    return res.status(201).json({
      success: true,
      message: 'Team created successfully.',
      team,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'create')
  }
}

async function getTeams(req, res) {
  try {
    const teams = await Team.find({
      $or: [{ owner: req.user.id }, { members: req.user.id }],
    })
      .populate(POPULATE_TEAM)
      .sort({ createdAt: -1 })

    return res.status(200).json({ success: true, teams })
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function getTeam(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team || (!isTeamOwner(team, req.user.id) && !includesMember(team, req.user.id))) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }

    await team.populate(POPULATE_TEAM)
    return res.status(200).json({ success: true, team })
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function updateTeam(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  const body = req.body
  const allowedFields = ['name', 'description']
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length === 0 ||
    Object.keys(body).some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide only the team name and/or description to update.',
    })
  }

  const updates = {}
  if (Object.hasOwn(body, 'name')) {
    if (
      typeof body.name !== 'string' ||
      !body.name.trim() ||
      body.name.trim().length > MAX_TEAM_NAME_LENGTH
    ) {
      return res.status(400).json({
        success: false,
        message: 'Team name is required and must be 100 characters or fewer.',
      })
    }
    updates.name = body.name.trim()
  }

  if (Object.hasOwn(body, 'description')) {
    if (
      typeof body.description !== 'string' ||
      body.description.trim().length > MAX_DESCRIPTION_LENGTH
    ) {
      return res.status(400).json({
        success: false,
        message: 'Description must be a string of 1000 characters or fewer.',
      })
    }
    updates.description = body.description.trim()
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (!isTeamOwner(team, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the team owner can update it.' })
    }

    Object.assign(team, updates)
    await team.save()
    await team.populate(POPULATE_TEAM)

    return res.status(200).json({
      success: true,
      message: 'Team updated successfully.',
      team,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'update')
  }
}

async function getOwnershipCandidates(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (!isTeamOwner(team, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the team owner can view ownership candidates.' })
    }

    const memberIds = team.members.filter(
      (memberId) => memberId.toString() !== team.owner.toString(),
    )
    const candidates = await User.find({
      _id: { $in: memberIds },
      emailVerified: { $ne: false },
      isActive: { $ne: false },
    })
      .select('_id name email')
      .sort({ name: 1, _id: 1 })

    return res.status(200).json({
      success: true,
      candidates: candidates.map((candidate) => ({
        id: candidate._id.toString(),
        name: candidate.name,
        email: candidate.email,
      })),
    })
  } catch (error) {
    console.error('Team ownership candidates could not be loaded.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to load ownership candidates at this time.',
    })
  }
}

async function transferOwnership(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  const body = req.body
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((field) => !['newOwnerId', 'confirmation'].includes(field)) ||
    body.confirmation !== true
  ) {
    return res.status(400).json({
      success: false,
      message: 'Select a new owner and explicitly confirm the ownership transfer.',
    })
  }
  if (!isValidObjectId(body.newOwnerId)) {
    return res.status(400).json({ success: false, message: 'A valid newOwnerId is required.' })
  }
  if (body.newOwnerId === req.user.id) {
    return res.status(400).json({ success: false, message: 'You already own this team.' })
  }

  let session
  let transferResult
  let updatedTeam
  try {
    session = await mongoose.startSession()
    await session.withTransaction(async () => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) {
        transferResult = 'missing'
        return
      }
      if (!isTeamOwner(team, req.user.id)) {
        transferResult = 'forbidden'
        return
      }
      if (!includesMember(team, body.newOwnerId)) {
        transferResult = 'notMember'
        return
      }

      const candidate = await User.findById(body.newOwnerId)
        .select('_id emailVerified isActive')
        .session(session)
      if (!candidate) {
        transferResult = 'userMissing'
        return
      }
      if (candidate.isActive === false || candidate.emailVerified === false) {
        transferResult = 'ineligible'
        return
      }

      const update = await Team.updateOne(
        {
          _id: team._id,
          owner: req.user.id,
          members: candidate._id,
        },
        {
          $set: { owner: candidate._id },
          $addToSet: { members: req.user.id },
        },
        { session, runValidators: true },
      )
      if (update.modifiedCount !== 1) {
        transferResult = 'conflict'
        return
      }

      updatedTeam = await Team.findById(team._id).session(session).populate(POPULATE_TEAM)
      if (!updatedTeam) {
        throw new Error('Transferred team could not be reloaded.')
      }
      transferResult = 'transferred'
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'transfer ownership of', true)
  } finally {
    if (session) await session.endSession()
  }

  if (transferResult === 'missing') {
    return res.status(404).json({ success: false, message: 'Team not found.' })
  }
  if (transferResult === 'forbidden') {
    return res.status(403).json({ success: false, message: 'Only the current team owner can transfer ownership.' })
  }
  if (transferResult === 'notMember') {
    return res.status(400).json({ success: false, message: 'The new owner must already be a team member.' })
  }
  if (transferResult === 'userMissing') {
    return res.status(404).json({ success: false, message: 'The selected user was not found.' })
  }
  if (transferResult === 'ineligible') {
    return res.status(403).json({
      success: false,
      message: 'The new owner must be an active user with a verified email address.',
    })
  }
  if (transferResult === 'conflict') {
    return res.status(409).json({ success: false, message: 'Team ownership changed before the transfer could complete.' })
  }
  if (transferResult !== 'transferred') {
    return res.status(409).json({ success: false, message: 'Ownership transfer could not be completed.' })
  }

  return res.status(200).json({
    success: true,
    message: 'Team ownership transferred successfully. You remain a team member.',
    team: updatedTeam,
  })
}

async function deleteTeam(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  let session
  let deletionResult
  try {
    session = await mongoose.startSession()
    await session.withTransaction(async () => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) {
        deletionResult = 'missing'
        return
      }
      if (!isTeamOwner(team, req.user.id)) {
        deletionResult = 'forbidden'
        return
      }

      await Comment.deleteMany({ team: team._id }, { session })
      await Invitation.deleteMany({ team: team._id }, { session })
      await Task.deleteMany({ team: team._id }, { session })
      await Notification.deleteMany({ team: team._id }, { session })
      const result = await Team.deleteOne({ _id: team._id }, { session })
      deletionResult = result.deletedCount === 1 ? 'deleted' : 'missing'
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'delete', true)
  } finally {
    if (session) await session.endSession()
  }

  if (deletionResult === 'missing') {
    return res.status(404).json({ success: false, message: 'Team not found.' })
  }
  if (deletionResult === 'forbidden') {
    return res.status(403).json({ success: false, message: 'Only the team owner can delete it.' })
  }

  return res.status(200).json({ success: true, message: 'Team and its related data deleted successfully.' })
}

async function addTeamMember(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  const { userId } = req.body || {}
  if (!isValidObjectId(userId)) {
    return res.status(400).json({ success: false, message: 'A valid userId is required.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (!isTeamOwner(team, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the team owner can add members.' })
    }
    if (includesMember(team, userId)) {
      return res.status(409).json({ success: false, message: 'User is already a team member.' })
    }

    const user = await User.findById(userId).select('name email role')
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' })
    }

    const updatedTeam = await Team.findOneAndUpdate(
      { _id: team._id, members: { $ne: user._id } },
      { $addToSet: { members: user._id } },
      { new: true, runValidators: true },
    ).populate(POPULATE_TEAM)

    if (!updatedTeam) {
      const currentTeam = await Team.findById(team._id)
      if (!currentTeam) {
        return res.status(404).json({ success: false, message: 'Team not found.' })
      }
      return res.status(409).json({ success: false, message: 'User is already a team member.' })
    }

    await createNotification({
      recipient: userId,
      sender: req.user.id,
      team: updatedTeam._id,
      type: 'team_member_added',
      message: `You were added to team "${updatedTeam.name}".`,
    })

    return res.status(200).json({
      success: true,
      message: 'Member added successfully.',
      team: updatedTeam,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'add member to')
  }
}

async function removeTeamMember(req, res) {
  if (!isValidObjectId(req.params.teamId) || !isValidObjectId(req.params.memberId)) {
    return res.status(400).json({ success: false, message: 'Invalid team or member ID.' })
  }

  let session
  let removalResult
  let updatedTeam
  try {
    session = await mongoose.startSession()
    await session.withTransaction(async () => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) {
        removalResult = 'missing'
        return
      }
      if (!isTeamOwner(team, req.user.id)) {
        removalResult = 'forbidden'
        return
      }
      if (req.params.memberId === team.owner.toString()) {
        removalResult = 'owner'
        return
      }
      if (!includesMember(team, req.params.memberId)) {
        removalResult = 'notMember'
        return
      }

      const teamUpdate = await Team.updateOne(
        { _id: team._id, members: req.params.memberId },
        { $pull: { members: req.params.memberId } },
        { session },
      )
      if (teamUpdate.modifiedCount !== 1) {
        removalResult = 'notMember'
        return
      }

      await Task.updateMany(
        { team: team._id, assignedTo: req.params.memberId },
        { $set: { assignedTo: null } },
        { session },
      )
      updatedTeam = await Team.findById(team._id).session(session).populate(POPULATE_TEAM)
      removalResult = updatedTeam ? 'removed' : 'missing'
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'remove member from', true)
  } finally {
    if (session) await session.endSession()
  }

  if (removalResult === 'missing') {
    return res.status(404).json({ success: false, message: 'Team not found.' })
  }
  if (removalResult === 'forbidden') {
    return res.status(403).json({ success: false, message: 'Only the team owner can remove members.' })
  }
  if (removalResult === 'owner') {
    return res.status(400).json({ success: false, message: 'The team owner cannot be removed.' })
  }
  if (removalResult === 'notMember') {
    return res.status(404).json({ success: false, message: 'User is not a member of this team.' })
  }

  return res.status(200).json({
    success: true,
    message: 'Member removed successfully; their assigned tasks are now unassigned.',
    team: updatedTeam,
  })
}

module.exports = {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeam,
  getTeams,
  getOwnershipCandidates,
  removeTeamMember,
  transferOwnership,
  updateTeam,
}

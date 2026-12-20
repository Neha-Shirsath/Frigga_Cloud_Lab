const { createHash, randomBytes } = require('node:crypto')
const mongoose = require('mongoose')
const Invitation = require('../models/Invitation')
const Team = require('../models/Team')
const User = require('../models/User')
const emailService = require('../services/email.service')
const { isTransactionUnsupportedError, TRANSACTION_SUPPORT_MESSAGE } = require('../utils/transaction')
const { isValidObjectId } = require('../utils/validation')

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function isTeamOwner(team, userId) {
  return team.owner.toString() === userId
}

function includesTeamMember(team, userId) {
  return (
    team.owner.toString() === userId ||
    team.members.some((memberId) => memberId.toString() === userId)
  )
}

function serializeInvitation(invitation, { includeEmail = false } = {}) {
  const team = invitation.team?.name
    ? { id: invitation.team._id.toString(), name: invitation.team.name }
    : undefined
  const inviter = invitation.inviter?.name
    ? {
      id: invitation.inviter._id.toString(),
      name: invitation.inviter.name,
    }
    : undefined

  return {
    id: invitation._id.toString(),
    ...(team ? { team } : {}),
    ...(includeEmail ? { email: invitation.inviteeEmail } : {}),
    ...(inviter ? { inviter } : {}),
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    createdAt: invitation.createdAt,
    ...(invitation.respondedAt ? { respondedAt: invitation.respondedAt } : {}),
  }
}

async function getVerifiedUser(userId) {
  const user = await User.findById(userId).select('_id email emailVerified isActive')
  if (!user || user.isActive === false) {
    return { error: 'missing' }
  }
  if (user.emailVerified === false) {
    return { error: 'unverified' }
  }
  return { user }
}

async function expireInvitations(filter) {
  await Invitation.updateMany(
    { ...filter, status: 'pending', expiresAt: { $lte: new Date() } },
    {
      $set: { status: 'expired' },
      $unset: { tokenHash: 1 },
    },
  )
}

async function createInvitation(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }
  const email = req.body?.email
  if (
    typeof email !== 'string' ||
    email.trim().length > 254 ||
    !EMAIL_PATTERN.test(email.trim().toLowerCase())
  ) {
    return res.status(400).json({ success: false, message: 'A valid registered email address is required.' })
  }

  const normalizedEmail = email.trim().toLowerCase()
  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (!isTeamOwner(team, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the team owner can invite users.' })
    }
    if (!emailService.isConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Team invitations are temporarily unavailable because email delivery is not configured.',
      })
    }

    const invitee = await User.findOne({
      email: normalizedEmail,
      emailVerified: { $ne: false },
      isActive: { $ne: false },
    }).select('_id name email')
    if (!invitee) {
      return res.status(404).json({ success: false, message: 'No eligible registered user was found.' })
    }
    if (includesTeamMember(team, invitee._id.toString())) {
      return res.status(409).json({ success: false, message: 'User is already a team member.' })
    }

    const invitationFilter = { team: team._id, inviteeEmail: normalizedEmail }
    await expireInvitations(invitationFilter)
    const existing = await Invitation.findOne({
      ...invitationFilter,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    })
    if (existing) {
      return res.status(409).json({ success: false, message: 'A pending invitation already exists for this user.' })
    }

    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)
    let invitation
    try {
      invitation = await Invitation.create({
        ...invitationFilter,
        inviter: req.user.id,
        tokenHash: hashToken(token),
        expiresAt,
        status: 'pending',
      })
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ success: false, message: 'A pending invitation already exists for this user.' })
      }
      throw error
    }

    const invitationUrl = new URL(`/invitations/${invitation._id}`, process.env.CLIENT_URL || 'http://localhost:5173')
    invitationUrl.hash = new URLSearchParams({ token }).toString()
    try {
      await emailService.sendTeamInvitationEmail({
        to: invitee.email,
        teamName: team.name,
        inviterName: req.user.name,
        invitationUrl: invitationUrl.toString(),
        expiresAt,
      })
    } catch (error) {
      console.error('Team invitation email delivery failed.', error.name)
      try {
        await Invitation.updateOne(
          { _id: invitation._id, tokenHash: hashToken(token), status: 'pending' },
          {
            $set: { status: 'cancelled', cancelledBy: req.user.id },
            $unset: { tokenHash: 1 },
          },
        )
      } catch (cleanupError) {
        console.error('Team invitation cleanup failed.', cleanupError.name)
      }
      return res.status(503).json({
        success: false,
        message: 'The invitation email could not be sent. Please try again later.',
      })
    }

    return res.status(201).json({
      success: true,
      message: 'Invitation sent successfully.',
      invitation: serializeInvitation({
        ...invitation.toObject(),
        team: { _id: team._id, name: team.name },
        inviter: { _id: req.user.id, name: req.user.name },
      }, { includeEmail: true }),
    })
  } catch (error) {
    console.error('Team invitation creation failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to create this invitation at this time.',
    })
  }
}

async function listTeamInvitations(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (!isTeamOwner(team, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the team owner can view pending invitations.' })
    }

    const filter = { team: team._id }
    await expireInvitations(filter)
    const invitations = await Invitation.find({
      ...filter,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    })
      .select('_id inviteeEmail inviter expiresAt status createdAt')
      .populate('inviter', 'name')
      .sort({ createdAt: -1 })

    return res.status(200).json({
      success: true,
      invitations: invitations.map((invitation) => serializeInvitation(invitation, { includeEmail: true })),
    })
  } catch (error) {
    console.error('Team invitations could not be loaded.', error.name)
    return res.status(500).json({ success: false, message: 'Unable to load team invitations at this time.' })
  }
}

async function listMyInvitations(req, res) {
  try {
    const result = await getVerifiedUser(req.user.id)
    if (result.error === 'missing') {
      return res.status(401).json({ success: false, message: 'Authentication required.' })
    }
    if (result.error === 'unverified') {
      return res.status(403).json({ success: false, message: 'Verify your email before viewing invitations.' })
    }

    const filter = { inviteeEmail: result.user.email }
    await expireInvitations(filter)
    const invitations = await Invitation.find({
      ...filter,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    })
      .select('_id team inviteeEmail inviter expiresAt status createdAt')
      .populate('team', 'name')
      .populate('inviter', 'name')
      .sort({ createdAt: -1 })

    return res.status(200).json({
      success: true,
      invitations: invitations.map((invitation) => serializeInvitation(invitation)),
    })
  } catch (error) {
    console.error('User invitations could not be loaded.', error.name)
    return res.status(500).json({ success: false, message: 'Unable to load your invitations at this time.' })
  }
}

async function getInvitationStatus(req, res) {
  if (!isValidObjectId(req.params.invitationId)) {
    return res.status(400).json({ success: false, message: 'Invalid invitation ID.' })
  }

  try {
    const invitation = await Invitation.findById(req.params.invitationId)
      .select('_id team inviteeEmail inviter expiresAt status createdAt respondedAt')
      .populate('inviter', 'name')
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invitation not found.' })
    }
    const [team, userResult] = await Promise.all([
      Team.findById(invitation.team).select('_id name owner'),
      getVerifiedUser(req.user.id),
    ])
    const isRecipient = !userResult.error && userResult.user.email === invitation.inviteeEmail
    const isOwner = team && isTeamOwner(team, req.user.id)
    if (!isRecipient && !isOwner) {
      return res.status(404).json({ success: false, message: 'Invitation not found.' })
    }

    if (invitation.status === 'pending' && invitation.expiresAt <= new Date()) {
      await Invitation.updateOne(
        { _id: invitation._id, status: 'pending', expiresAt: { $lte: new Date() } },
        { $set: { status: 'expired' }, $unset: { tokenHash: 1 } },
      )
      invitation.status = 'expired'
    }

    return res.status(200).json({
      success: true,
      invitation: {
        ...serializeInvitation(invitation, { includeEmail: Boolean(isOwner) }),
        ...(team ? { team: { id: team._id.toString(), name: team.name } } : {}),
      },
    })
  } catch (error) {
    console.error('Invitation status could not be loaded.', error.name)
    return res.status(500).json({ success: false, message: 'Unable to load invitation status at this time.' })
  }
}

async function cancelTeamInvitation(req, res) {
  if (!isValidObjectId(req.params.teamId) || !isValidObjectId(req.params.invitationId)) {
    return res.status(400).json({ success: false, message: 'Invalid team or invitation ID.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (!isTeamOwner(team, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the team owner can cancel invitations.' })
    }

    const filter = {
      _id: req.params.invitationId,
      team: team._id,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    }
    const invitation = await Invitation.findOneAndUpdate(
      filter,
      {
        $set: { status: 'cancelled', cancelledBy: req.user.id },
        $unset: { tokenHash: 1 },
      },
      { new: true },
    )
      .select('_id inviteeEmail inviter expiresAt status createdAt')
      .populate('inviter', 'name')
    if (!invitation) {
      return res.status(409).json({ success: false, message: 'Invitation is no longer pending.' })
    }

    return res.status(200).json({
      success: true,
      message: 'Invitation cancelled successfully.',
      invitation: serializeInvitation(invitation, { includeEmail: true }),
    })
  } catch (error) {
    console.error('Team invitation cancellation failed.', error.name)
    return res.status(500).json({ success: false, message: 'Unable to cancel this invitation at this time.' })
  }
}

async function respondToInvitation(req, res, responseStatus) {
  if (!isValidObjectId(req.params.invitationId)) {
    return res.status(400).json({ success: false, message: 'Invalid invitation ID.' })
  }
  const suppliedToken = req.body?.token
  if (suppliedToken !== undefined && (
    typeof suppliedToken !== 'string' ||
    !INVITATION_TOKEN_PATTERN.test(suppliedToken)
  )) {
    return res.status(400).json({ success: false, message: 'Invalid invitation token.' })
  }

  try {
    const userResult = await getVerifiedUser(req.user.id)
    if (userResult.error === 'missing') {
      return res.status(401).json({ success: false, message: 'Authentication required.' })
    }
    if (userResult.error === 'unverified') {
      return res.status(403).json({
        success: false,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Verify your email before responding to invitations.',
      })
    }

    const filter = {
      _id: req.params.invitationId,
      inviteeEmail: userResult.user.email,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    }
    if (suppliedToken !== undefined) {
      filter.tokenHash = hashToken(suppliedToken)
    }

    if (responseStatus === 'rejected') {
      const invitation = await Invitation.findOneAndUpdate(
        filter,
        {
          $set: {
            status: 'rejected',
            respondedBy: userResult.user._id,
            respondedAt: new Date(),
          },
          $unset: { tokenHash: 1 },
        },
        { new: true },
      ).select('_id team inviteeEmail expiresAt status createdAt respondedAt')
      if (!invitation) {
        return res.status(404).json({ success: false, message: 'Invitation not found or is no longer valid.' })
      }
      return res.status(200).json({
        success: true,
        message: 'Invitation declined.',
        invitation: serializeInvitation(invitation),
      })
    }

    return await acceptInvitation(req, res, userResult.user, filter)
  } catch (error) {
    console.error(`Invitation ${responseStatus} failed.`, error.name)
    return res.status(500).json({ success: false, message: 'Unable to respond to this invitation at this time.' })
  }
}

async function acceptInvitation(req, res, user, invitationFilter) {
  let session
  let result
  try {
    session = await mongoose.startSession()
    await session.withTransaction(async () => {
      const invitation = await Invitation.findOne(invitationFilter).session(session)
      if (!invitation) {
        result = 'invalid'
        return
      }

      const team = await Team.findById(invitation.team).session(session)
      if (!team) {
        result = 'teamMissing'
        return
      }
      if (includesTeamMember(team, user._id.toString())) {
        await Invitation.updateOne(
          { _id: invitation._id, status: 'pending' },
          {
            $set: { status: 'cancelled', cancelledBy: user._id },
            $unset: { tokenHash: 1 },
          },
          { session },
        )
        result = 'alreadyMember'
        return
      }

      const claim = await Invitation.updateOne(
        invitationFilter,
        {
          $set: {
            status: 'accepted',
            respondedBy: user._id,
            respondedAt: new Date(),
          },
          $unset: { tokenHash: 1 },
        },
        { session },
      )
      if (claim.modifiedCount !== 1) {
        result = 'invalid'
        return
      }

      const addition = await Team.updateOne(
        { _id: team._id, owner: { $ne: user._id }, members: { $ne: user._id } },
        { $addToSet: { members: user._id } },
        { session },
      )
      if (addition.modifiedCount !== 1) {
        await Invitation.updateOne(
          { _id: invitation._id, status: 'accepted' },
          {
            $set: { status: 'cancelled', cancelledBy: user._id },
            $unset: { tokenHash: 1 },
          },
          { session },
        )
        result = 'alreadyMember'
        return
      }
      result = 'accepted'
    })
  } catch (error) {
    if (isTransactionUnsupportedError(error)) {
      console.error('Invitation acceptance failed. MongoDB transaction support is unavailable.', error.name)
      return res.status(503).json({
        success: false,
        code: 'TRANSACTION_SUPPORT_REQUIRED',
        message: TRANSACTION_SUPPORT_MESSAGE,
      })
    }
    throw error
  } finally {
    if (session) await session.endSession()
  }

  if (result === 'alreadyMember') {
    return res.status(409).json({ success: false, message: 'You are already a member of this team.' })
  }
  if (result !== 'accepted') {
    return res.status(404).json({ success: false, message: 'Invitation not found or is no longer valid.' })
  }
  return res.status(200).json({
    success: true,
    message: 'Invitation accepted. You have joined the team.',
    invitation: { id: req.params.invitationId, status: 'accepted' },
  })
}

module.exports = {
  cancelTeamInvitation,
  createInvitation,
  getInvitationStatus,
  listMyInvitations,
  listTeamInvitations,
  rejectInvitation(req, res) {
    return respondToInvitation(req, res, 'rejected')
  },
  acceptInvitation(req, res) {
    return respondToInvitation(req, res, 'accepted')
  },
}

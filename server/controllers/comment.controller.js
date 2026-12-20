const mongoose = require('mongoose')
const Comment = require('../models/Comment')
const Task = require('../models/Task')
const Team = require('../models/Team')
const { createNotifications } = require('../services/notification.service')

const MAX_COMMENT_LENGTH = 2000
const POPULATE_AUTHOR = { path: 'author', select: 'name email role' }

function isValidObjectId(value) {
  return typeof value === 'string' && mongoose.isValidObjectId(value)
}

function isTeamMember(team, userId) {
  return (
    team.owner.toString() === userId ||
    team.members.some((memberId) => memberId.toString() === userId)
  )
}

function validateContent(content) {
  if (typeof content !== 'string') {
    return 'Comment content is required.'
  }

  const trimmedContent = content.trim()
  if (!trimmedContent) {
    return 'Comment content cannot be empty.'
  }
  if (trimmedContent.length > MAX_COMMENT_LENGTH) {
    return 'Comment content must be 2000 characters or fewer.'
  }

  return null
}

function sendDatabaseError(res, error, action) {
  console.error(`Comment ${action} failed.`, error.name)

  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid comment data.',
    })
  }

  return res.status(500).json({
    success: false,
    message: `Unable to ${action} comment at this time.`,
  })
}

async function findAccessibleTask(taskId, userId, res) {
  const task = await Task.findById(taskId)
  if (!task) {
    res.status(404).json({ success: false, message: 'Task not found.' })
    return null
  }

  const team = await Team.findById(task.team)
  if (!team) {
    res.status(404).json({ success: false, message: 'Task not found.' })
    return null
  }
  if (!isTeamMember(team, userId)) {
    res.status(403).json({
      success: false,
      message: 'You must be a team member to access task comments.',
    })
    return null
  }

  return { task, team }
}

async function findAccessibleComment(commentId, userId, res) {
  const comment = await Comment.findById(commentId)
  if (!comment) {
    res.status(404).json({ success: false, message: 'Comment not found.' })
    return null
  }

  const access = await findAccessibleTask(comment.task.toString(), userId, res)
  if (!access) {
    return null
  }
  if (access.task.team.toString() !== comment.team.toString()) {
    res.status(404).json({ success: false, message: 'Comment not found.' })
    return null
  }

  return { ...access, comment }
}

async function createComment(req, res) {
  const contentError = validateContent(req.body?.content)
  if (contentError) {
    return res.status(400).json({ success: false, message: contentError })
  }
  if (!isValidObjectId(req.params.taskId)) {
    return res.status(400).json({ success: false, message: 'Invalid task ID.' })
  }

  try {
    const access = await findAccessibleTask(req.params.taskId, req.user.id, res)
    if (!access) {
      return
    }

    const comment = await Comment.create({
      content: req.body.content.trim(),
      task: access.task._id,
      team: access.team._id,
      author: req.user.id,
    })
    await createNotifications({
      recipients: [access.task.createdBy, access.task.assignedTo],
      sender: req.user.id,
      team: access.team._id,
      task: access.task._id,
      type: 'comment_added',
      message: `New comment on task "${access.task.title}".`,
    })
    await comment.populate(POPULATE_AUTHOR)

    return res.status(201).json({
      success: true,
      message: 'Comment created successfully.',
      comment,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'create')
  }
}

async function getTaskComments(req, res) {
  if (!isValidObjectId(req.params.taskId)) {
    return res.status(400).json({ success: false, message: 'Invalid task ID.' })
  }

  try {
    const access = await findAccessibleTask(req.params.taskId, req.user.id, res)
    if (!access) {
      return
    }

    const comments = await Comment.find({
      task: access.task._id,
      team: access.team._id,
    })
      .populate(POPULATE_AUTHOR)
      .sort({ createdAt: 1 })

    return res.status(200).json({
      success: true,
      message: 'Task comments retrieved successfully.',
      comments,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function updateComment(req, res) {
  const contentError = validateContent(req.body?.content)
  if (contentError) {
    return res.status(400).json({ success: false, message: contentError })
  }
  if (!isValidObjectId(req.params.commentId)) {
    return res.status(400).json({ success: false, message: 'Invalid comment ID.' })
  }

  try {
    const access = await findAccessibleComment(req.params.commentId, req.user.id, res)
    if (!access) {
      return
    }
    if (access.comment.author.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Only the comment author can edit this comment.',
      })
    }

    access.comment.content = req.body.content.trim()
    await access.comment.save()
    await access.comment.populate(POPULATE_AUTHOR)

    return res.status(200).json({
      success: true,
      message: 'Comment updated successfully.',
      comment: access.comment,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'update')
  }
}

async function deleteComment(req, res) {
  if (!isValidObjectId(req.params.commentId)) {
    return res.status(400).json({ success: false, message: 'Invalid comment ID.' })
  }

  try {
    const access = await findAccessibleComment(req.params.commentId, req.user.id, res)
    if (!access) {
      return
    }

    const isAuthor = access.comment.author.toString() === req.user.id
    const isTeamOwner = access.team.owner.toString() === req.user.id
    if (!isAuthor && !isTeamOwner) {
      return res.status(403).json({
        success: false,
        message: 'Only the comment author or team owner can delete this comment.',
      })
    }

    await access.comment.deleteOne()
    return res.status(200).json({
      success: true,
      message: 'Comment deleted successfully.',
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'delete')
  }
}

module.exports = {
  createComment,
  deleteComment,
  getTaskComments,
  updateComment,
}

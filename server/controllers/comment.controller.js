const Comment = require('../models/Comment')
const Task = require('../models/Task')
const Team = require('../models/Team')
const { createNotifications } = require('../services/notification.service')
const { isValidObjectId } = require('../utils/validation')
const {
  escapeRegex,
  getPaginationMetadata,
  hasOnlyAllowedQueryParams,
  parsePagination,
  parseSort,
} = require('../utils/pagination')

const MAX_COMMENT_LENGTH = 2000
const MAX_SEARCH_LENGTH = 100
const COMMENT_LIST_QUERY_PARAMS = new Set([
  'page',
  'limit',
  'authorId',
  'createdAfter',
  'createdBefore',
  'search',
  'sortBy',
  'sortOrder',
])
const COMMENT_SORT_FIELDS = ['createdAt', 'updatedAt', 'content']
const POPULATE_AUTHOR = { path: 'author', select: 'name email role' }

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

    if (!hasOnlyAllowedQueryParams(req.query, COMMENT_LIST_QUERY_PARAMS)) {
      return res.status(400).json({
        success: false,
        message: 'Unsupported comment list query parameter.',
      })
    }

    const pagination = parsePagination(req.query)
    if (!pagination) {
      return res.status(400).json({
        success: false,
        message: 'Page must be a positive integer and limit must be between 1 and 100.',
      })
    }

    const sorting = parseSort(req.query, {
      fields: COMMENT_SORT_FIELDS,
      defaultBy: 'createdAt',
      defaultOrder: 'asc',
    })
    if (!sorting) {
      return res.status(400).json({
        success: false,
        message: 'Invalid comment sort field or order.',
      })
    }

    const filter = {
      task: access.task._id,
      team: access.team._id,
    }
    if (req.query.authorId !== undefined) {
      if (!isValidObjectId(req.query.authorId)) {
        return res.status(400).json({ success: false, message: 'Invalid authorId filter.' })
      }
      filter.author = req.query.authorId
    }
    if (req.query.search !== undefined) {
      if (
        typeof req.query.search !== 'string' ||
        !req.query.search.trim() ||
        req.query.search.trim().length > MAX_SEARCH_LENGTH
      ) {
        return res.status(400).json({
          success: false,
          message: `Search must be between 1 and ${MAX_SEARCH_LENGTH} characters.`,
        })
      }
      filter.content = new RegExp(escapeRegex(req.query.search.trim()), 'i')
    }

    const createdAtFilter = {}
    for (const [parameter, operator] of [['createdAfter', '$gte'], ['createdBefore', '$lte']]) {
      if (req.query[parameter] !== undefined) {
        const date = new Date(req.query[parameter])
        if (typeof req.query[parameter] !== 'string' || !req.query[parameter] || Number.isNaN(date.getTime())) {
          return res.status(400).json({ success: false, message: `Invalid ${parameter} filter.` })
        }
        createdAtFilter[operator] = date
      }
    }
    if (
      createdAtFilter.$gte &&
      createdAtFilter.$lte &&
      createdAtFilter.$gte > createdAtFilter.$lte
    ) {
      return res.status(400).json({
        success: false,
        message: 'createdAfter must not be later than createdBefore.',
      })
    }
    if (Object.keys(createdAtFilter).length) {
      filter.createdAt = createdAtFilter
    }

    const [comments, totalItems] = await Promise.all([
      Comment.find(filter)
        .populate(POPULATE_AUTHOR)
        .sort(sorting.sort)
        .skip(pagination.skip)
        .limit(pagination.limit),
      Comment.countDocuments(filter),
    ])

    const response = {
      success: true,
      message: 'Task comments retrieved successfully.',
      data: comments,
      ...getPaginationMetadata(pagination.page, pagination.limit, totalItems),
    }
    if (Object.keys(req.query).length === 0) {
      response.comments = comments
    }

    return res.status(200).json(response)
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function updateComment(req, res) {
  if (
    !req.body ||
    typeof req.body !== 'object' ||
    Array.isArray(req.body) ||
    Object.keys(req.body).length !== 1 ||
    !Object.hasOwn(req.body, 'content')
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide only the comment content to update.',
    })
  }

  const contentError = validateContent(req.body.content)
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

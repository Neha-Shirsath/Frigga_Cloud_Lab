const mongoose = require('mongoose')
const Notification = require('../models/Notification')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')

const NOTIFICATION_TYPES = [
  'task_assigned',
  'task_updated',
  'comment_added',
  'team_member_added',
]

function getId(value) {
  if (value === undefined || value === null) {
    return null
  }

  const id = typeof value === 'object' && value._id ? value._id : value
  const normalizedId = typeof id.toHexString === 'function' ? id.toHexString() : String(id)
  return normalizedId.toLowerCase()
}

async function createNotification(data) {
  try {
    const recipient = getId(data?.recipient)
    const sender = getId(data?.sender)
    const team = getId(data?.team)
    const task = getId(data?.task)
    const message = data?.message

    if (
      !mongoose.isValidObjectId(recipient) ||
      (sender && !mongoose.isValidObjectId(sender)) ||
      (team && !mongoose.isValidObjectId(team)) ||
      (task && !mongoose.isValidObjectId(task)) ||
      !NOTIFICATION_TYPES.includes(data?.type) ||
      typeof message !== 'string' ||
      !message.trim()
    ) {
      console.error('Notification skipped because its data is invalid.')
      return null
    }

    if (sender && recipient === sender) {
      return null
    }

    const referenceChecks = [User.exists({ _id: recipient })]
    if (sender) referenceChecks.push(User.exists({ _id: sender }))
    if (team) referenceChecks.push(Team.exists({ _id: team }))
    if (task) referenceChecks.push(Task.exists({ _id: task }))

    const referencesExist = await Promise.all(referenceChecks)
    if (referencesExist.some((exists) => !exists)) {
      console.error('Notification skipped because a referenced record does not exist.')
      return null
    }

    return await Notification.create({
      recipient,
      ...(sender ? { sender } : {}),
      ...(team ? { team } : {}),
      ...(task ? { task } : {}),
      type: data.type,
      message: message.trim(),
    })
  } catch (error) {
    console.error('Notification creation failed.', error.name)
    return null
  }
}

async function createNotifications({ recipients, ...notificationData }) {
  try {
    const uniqueRecipients = [...new Set((recipients || []).map(getId).filter(Boolean))]
    const notifications = await Promise.all(
      uniqueRecipients.map((recipient) =>
        createNotification({ ...notificationData, recipient }),
      ),
    )
    return notifications.filter(Boolean)
  } catch (error) {
    console.error('Notification creation failed.', error.name)
    return []
  }
}

module.exports = { createNotification, createNotifications }

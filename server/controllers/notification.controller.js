const mongoose = require('mongoose')
const Notification = require('../models/Notification')
const { createNotification } = require('../services/notification.service')

const DEFAULT_PAGE = 1
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const POPULATE_SENDER = { path: 'sender', select: 'name email role' }

function isValidObjectId(value) {
  return typeof value === 'string' && mongoose.isValidObjectId(value)
}

function sendDatabaseError(res, error, action) {
  console.error(`Notification ${action} failed.`, error.name)

  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid notification data.',
    })
  }

  return res.status(500).json({
    success: false,
    message: `Unable to ${action} notifications at this time.`,
  })
}

function parsePagination(query) {
  const page = query.page === undefined ? DEFAULT_PAGE : Number(query.page)
  const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit)

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_LIMIT
  ) {
    return null
  }

  return { page, limit }
}

async function getMyNotifications(req, res) {
  const pagination = parsePagination(req.query)
  if (!pagination) {
    return res.status(400).json({
      success: false,
      message: `Page must be a positive integer and limit must be between 1 and ${MAX_LIMIT}.`,
    })
  }

  try {
    const filter = { recipient: req.user.id }
    const [notifications, total] = await Promise.all([
      Notification.find(filter)
        .populate(POPULATE_SENDER)
        .sort({ createdAt: -1 })
        .skip((pagination.page - 1) * pagination.limit)
        .limit(pagination.limit),
      Notification.countDocuments(filter),
    ])

    return res.status(200).json({
      success: true,
      message: 'Notifications retrieved successfully.',
      notifications,
      pagination: {
        ...pagination,
        total,
        totalPages: Math.ceil(total / pagination.limit),
      },
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function getUnreadCount(req, res) {
  try {
    const count = await Notification.countDocuments({
      recipient: req.user.id,
      isRead: false,
    })

    return res.status(200).json({
      success: true,
      message: 'Unread notification count retrieved successfully.',
      count,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'count')
  }
}

async function markNotificationAsRead(req, res) {
  if (!isValidObjectId(req.params.notificationId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid notification ID.',
    })
  }

  try {
    const notification = await Notification.findById(req.params.notificationId)
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found.',
      })
    }
    if (notification.recipient.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'You can only update your own notifications.',
      })
    }

    notification.isRead = true
    await notification.save()
    await notification.populate(POPULATE_SENDER)

    return res.status(200).json({
      success: true,
      message: 'Notification marked as read.',
      notification,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'update')
  }
}

async function markAllNotificationsAsRead(req, res) {
  try {
    const result = await Notification.updateMany(
      { recipient: req.user.id, isRead: false },
      { $set: { isRead: true } },
    )

    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read.',
      modifiedCount: result.modifiedCount,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'update')
  }
}

async function deleteNotification(req, res) {
  if (!isValidObjectId(req.params.notificationId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid notification ID.',
    })
  }

  try {
    const notification = await Notification.findById(req.params.notificationId)
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found.',
      })
    }
    if (notification.recipient.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'You can only delete your own notifications.',
      })
    }

    await notification.deleteOne()
    return res.status(200).json({
      success: true,
      message: 'Notification deleted successfully.',
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'delete')
  }
}

module.exports = {
  createNotification,
  deleteNotification,
  getMyNotifications,
  getUnreadCount,
  markAllNotificationsAsRead,
  markNotificationAsRead,
}

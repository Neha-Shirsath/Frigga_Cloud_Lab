const express = require('express')
const {
  deleteNotification,
  getMyNotifications,
  getUnreadCount,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} = require('../controllers/notification.controller')
const authenticateToken = require('../middleware/auth.middleware')

const router = express.Router()

router.get('/', authenticateToken, getMyNotifications)
router.get('/unread-count', authenticateToken, getUnreadCount)
router.patch('/read-all', authenticateToken, markAllNotificationsAsRead)
router.patch('/:notificationId/read', authenticateToken, markNotificationAsRead)
router.delete('/:notificationId', authenticateToken, deleteNotification)

module.exports = router

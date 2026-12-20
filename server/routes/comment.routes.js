const express = require('express')
const {
  createComment,
  deleteComment,
  getTaskComments,
  updateComment,
} = require('../controllers/comment.controller')
const authenticateToken = require('../middleware/auth.middleware')

const router = express.Router()

router.route('/tasks/:taskId/comments')
  .post(authenticateToken, createComment)
  .get(authenticateToken, getTaskComments)

router.route('/comments/:commentId')
  .patch(authenticateToken, updateComment)
  .delete(authenticateToken, deleteComment)

module.exports = router

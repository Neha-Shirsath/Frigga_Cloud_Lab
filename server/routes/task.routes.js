const express = require('express')
const {
  assignTask,
  createTask,
  deleteTask,
  getTaskById,
  getTeamTasks,
  updateTask,
} = require('../controllers/task.controller')
const authenticateToken = require('../middleware/auth.middleware')

const router = express.Router()

router.route('/teams/:teamId/tasks')
  .post(authenticateToken, createTask)
  .get(authenticateToken, getTeamTasks)

router.route('/tasks/:taskId')
  .get(authenticateToken, getTaskById)
  .patch(authenticateToken, updateTask)
  .delete(authenticateToken, deleteTask)

router.patch('/tasks/:taskId/assign', authenticateToken, assignTask)

module.exports = router

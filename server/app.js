const cors = require('cors')
const express = require('express')
const helmet = require('helmet')
const authRoutes = require('./routes/auth.routes')
const commentRoutes = require('./routes/comment.routes')
const dashboardRoutes = require('./routes/dashboard.routes')
const healthRoutes = require('./routes/health.routes')
const invitationRoutes = require('./routes/invitation.routes')
const notificationRoutes = require('./routes/notification.routes')
const teamRoutes = require('./routes/team.routes')
const taskRoutes = require('./routes/task.routes')
const userRoutes = require('./routes/user.routes')

const app = express()

app.use(helmet())
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }))
app.use(express.json())
app.use('/api', healthRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/users', userRoutes)
app.use('/api/teams', teamRoutes)
app.use('/api/invitations', invitationRoutes)
app.use('/api', taskRoutes)
app.use('/api', commentRoutes)
app.use('/api/notifications', notificationRoutes)

app.use((req, res) => {
  return res.status(404).json({
    success: false,
    message: 'API route not found.',
  })
})

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error)
  }

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500
  console.error('Unhandled request error.', error.name)

  return res.status(status).json({
    success: false,
    message: status < 500 ? 'Invalid request.' : 'An unexpected server error occurred.',
  })
})

module.exports = app

const cors = require('cors')
const express = require('express')
const helmet = require('helmet')
const healthRoutes = require('./routes/health.routes')

const app = express()

app.use(helmet())
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }))
app.use(express.json())
app.use('/api', healthRoutes)

module.exports = app

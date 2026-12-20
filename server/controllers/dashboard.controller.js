const mongoose = require('mongoose')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')
const { isValidObjectId } = require('../utils/validation')

function sendDatabaseError(res, error) {
  console.error('Dashboard summary failed.', error.name)
  return res.status(500).json({
    success: false,
    message: 'Unable to load dashboard summary at this time.',
  })
}

async function getDashboardSummary(req, res) {
  if (!isValidObjectId(req.user.id)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' })
  }

  try {
    const userId = new mongoose.Types.ObjectId(req.user.id)
    const teams = await Team.aggregate([
      {
        $match: {
          $or: [{ owner: userId }, { members: userId }],
        },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $project: {
          _id: 1,
          name: 1,
          memberCount: { $size: { $ifNull: ['$members', []] } },
        },
      },
    ])

    let taskSummary = {
      totalTasks: 0,
      pendingTasks: 0,
      inProgressTasks: 0,
      completedTasks: 0,
      recentTasks: [],
    }

    if (teams.length) {
      const teamIds = teams.map((team) => team._id)
      const [result] = await Task.aggregate([
        { $match: { team: { $in: teamIds } } },
        { $sort: { updatedAt: -1, _id: -1 } },
        {
          $project: {
            _id: 1,
            title: 1,
            team: 1,
            status: 1,
            dueDate: 1,
            updatedAt: 1,
            assignedTo: 1,
          },
        },
        {
          $facet: {
            statistics: [
              {
                $group: {
                  _id: null,
                  totalTasks: { $sum: 1 },
                  pendingTasks: {
                    $sum: { $cond: [{ $eq: ['$status', 'todo'] }, 1, 0] },
                  },
                  inProgressTasks: {
                    $sum: { $cond: [{ $eq: ['$status', 'in-progress'] }, 1, 0] },
                  },
                  completedTasks: {
                    $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
                  },
                },
              },
              { $project: { _id: 0 } },
            ],
            recentTasks: [
              { $limit: 5 },
              {
                $lookup: {
                  from: User.collection.name,
                  let: { assigneeId: '$assignedTo' },
                  pipeline: [
                    { $match: { $expr: { $eq: ['$_id', '$$assigneeId'] } } },
                    { $project: { _id: 1, name: 1 } },
                  ],
                  as: 'assignee',
                },
              },
              { $unwind: { path: '$assignee', preserveNullAndEmptyArrays: true } },
              {
                $project: {
                  _id: 1,
                  title: 1,
                  team: 1,
                  status: 1,
                  dueDate: 1,
                  updatedAt: 1,
                  assignedTo: {
                    $cond: [
                      { $ifNull: ['$assignee', false] },
                      { _id: '$assignee._id', name: '$assignee.name' },
                      null,
                    ],
                  },
                },
              },
            ],
          },
        },
      ])

      taskSummary = {
        ...taskSummary,
        ...(result?.statistics?.[0] || {}),
        recentTasks: result?.recentTasks || [],
      }
    }

    return res.status(200).json({
      success: true,
      summary: {
        teams,
        totalTeams: teams.length,
        ...taskSummary,
      },
    })
  } catch (error) {
    return sendDatabaseError(res, error)
  }
}

module.exports = { getDashboardSummary }

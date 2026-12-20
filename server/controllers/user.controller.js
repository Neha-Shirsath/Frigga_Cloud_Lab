const Team = require('../models/Team')
const User = require('../models/User')
const { isValidObjectId } = require('../utils/validation')
const {
  escapeRegex,
  getPaginationMetadata,
  hasOnlyAllowedQueryParams,
  parsePagination,
} = require('../utils/pagination')

const MAX_SEARCH_LIMIT = 20
const ALLOWED_SEARCH_PARAMS = new Set(['q', 'page', 'limit'])

async function searchTeamUsers(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }
  if (!hasOnlyAllowedQueryParams(req.query, ALLOWED_SEARCH_PARAMS)) {
    return res.status(400).json({ success: false, message: 'Unsupported user search parameter.' })
  }

  const searchTerm = req.query.q
  const pagination = parsePagination(req.query)
  if (
    typeof searchTerm !== 'string' ||
    searchTerm.trim().length < 2 ||
    searchTerm.trim().length > 100 ||
    !pagination ||
    pagination.limit > MAX_SEARCH_LIMIT
  ) {
    return res.status(400).json({
      success: false,
      message: 'Search text must be 2 to 100 characters; page and limit must be valid (maximum limit 20).',
    })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (!team) {
      return res.status(404).json({ success: false, message: 'Team not found.' })
    }
    if (team.owner.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Only the team owner can search for invitees.' })
    }

    const excludedIds = [
      team.owner.toString(),
      ...team.members.map((memberId) => memberId.toString()),
      req.user.id,
    ]
    const expression = new RegExp(escapeRegex(searchTerm.trim()), 'i')
    const filter = {
      _id: { $nin: [...new Set(excludedIds)] },
      emailVerified: { $ne: false },
      isActive: { $ne: false },
      $or: [{ name: expression }, { email: expression }],
    }
    const [users, totalItems] = await Promise.all([
      User.find(filter)
        .select('_id name email')
        .sort({ name: 1, _id: 1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      User.countDocuments(filter),
    ])

    return res.status(200).json({
      success: true,
      data: users.map((user) => ({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      })),
      ...getPaginationMetadata(pagination.page, pagination.limit, totalItems),
    })
  } catch (error) {
    console.error('Team user search failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to search for team invitees at this time.',
    })
  }
}

module.exports = { searchTeamUsers }

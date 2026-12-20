const DEFAULT_PAGE = 1
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

function parsePositiveInteger(value, defaultValue) {
  if (value === undefined) {
    return defaultValue
  }
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    return null
  }

  const parsedValue = Number(value)
  return Number.isSafeInteger(parsedValue) ? parsedValue : null
}

function parsePagination(query) {
  const page = parsePositiveInteger(query.page, DEFAULT_PAGE)
  const limit = parsePositiveInteger(query.limit, DEFAULT_LIMIT)
  if (page === null || limit === null || limit > MAX_LIMIT) {
    return null
  }

  const skip = (page - 1) * limit
  if (!Number.isSafeInteger(skip)) {
    return null
  }

  return { page, limit, skip }
}

function parseSort(query, { fields, defaultBy, defaultOrder }) {
  const sortBy = query.sortBy === undefined ? defaultBy : query.sortBy
  const sortOrder = query.sortOrder === undefined ? defaultOrder : query.sortOrder
  if (
    typeof sortBy !== 'string' ||
    !fields.includes(sortBy) ||
    !['asc', 'desc'].includes(sortOrder)
  ) {
    return null
  }

  const direction = sortOrder === 'asc' ? 1 : -1
  return {
    sortBy,
    sortOrder,
    sort: { [sortBy]: direction, _id: direction },
  }
}

function hasOnlyAllowedQueryParams(query, allowedParams) {
  return Object.keys(query).every((key) => allowedParams.has(key))
}

function getPaginationMetadata(page, limit, totalItems) {
  const totalPages = Math.ceil(totalItems / limit)
  return {
    currentPage: page,
    totalPages,
    totalItems,
    limit,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

module.exports = {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  escapeRegex,
  getPaginationMetadata,
  hasOnlyAllowedQueryParams,
  parsePagination,
  parseSort,
}

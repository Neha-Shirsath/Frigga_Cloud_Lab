function isTransactionUnsupportedError(error) {
  return error?.code === 20 || (
    error?.codeName === 'IllegalOperation' &&
    typeof error.message === 'string' &&
    /transaction numbers are only allowed|transactions? (?:are|is) not supported/i.test(error.message)
  )
}

const TRANSACTION_SUPPORT_MESSAGE = 'This operation requires MongoDB transactions. Configure MongoDB as a replica set or supported sharded cluster.'

module.exports = { isTransactionUnsupportedError, TRANSACTION_SUPPORT_MESSAGE }

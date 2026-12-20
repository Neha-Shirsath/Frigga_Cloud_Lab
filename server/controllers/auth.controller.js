const bcrypt = require('bcryptjs')
const { createHash, randomBytes } = require('node:crypto')
const jwt = require('jsonwebtoken')
const emailService = require('../services/email.service')
const User = require('../models/User')

const BCRYPT_SALT_ROUNDS = 12
const PASSWORD_MIN_LENGTH = 8
const PASSWORD_VALIDATION_MESSAGE = 'Password must be at least 8 characters long and cannot be blank.'
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PASSWORD_RESET_MESSAGE = 'If an account exists for that email, password reset instructions will be sent.'
const INVALID_RESET_TOKEN_MESSAGE = 'This password reset link is invalid or has expired.'
const REGISTRATION_MESSAGE = 'If an account can be created for this email, verification instructions will be sent.'
const VERIFICATION_MESSAGE = 'If an account exists and needs verification, verification instructions will be sent.'
const INVALID_VERIFICATION_TOKEN_MESSAGE = 'This verification link is invalid, expired, or already used.'

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function isValidNewPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= PASSWORD_MIN_LENGTH &&
    Boolean(password.trim())
  )
}

function sendPasswordResetResponse(res) {
  return res.status(202).json({ success: true, message: PASSWORD_RESET_MESSAGE })
}

function sendRegistrationResponse(res) {
  return res.status(202).json({ success: true, message: REGISTRATION_MESSAGE })
}

function sendVerificationResponse(res) {
  return res.status(202).json({ success: true, message: VERIFICATION_MESSAGE })
}

async function issueEmailVerification(user) {
  if (!user || user.isActive === false || user.emailVerified !== false || !emailService.isConfigured()) {
    return
  }

  const token = randomBytes(32).toString('base64url')
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS)

  try {
    const updateResult = await User.updateOne(
      { _id: user._id, emailVerified: false },
      {
        $set: {
          emailVerificationTokenHash: tokenHash,
          emailVerificationExpires: expiresAt,
        },
      },
    )
    if (updateResult.matchedCount !== 1) {
      return
    }

    const verificationUrl = new URL('/verify-email', process.env.CLIENT_URL || 'http://localhost:5173')
    verificationUrl.hash = new URLSearchParams({ token }).toString()
    await emailService.sendEmailVerificationEmail({
      to: user.email,
      verificationUrl: verificationUrl.toString(),
    })
  } catch (error) {
    console.error('Email verification delivery failed.', error.name)
    try {
      await User.updateOne(
        { _id: user._id, emailVerificationTokenHash: tokenHash },
        { $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1 } },
      )
    } catch (cleanupError) {
      console.error('Email verification token cleanup failed.', cleanupError.name)
    }
  }
}

async function login(req, res) {
  const { email, password } = req.body || {}

  if (
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    return res.status(400).json({
      success: false,
      message: 'Email and password are required.',
    })
  }

  const normalizedEmail = email.trim().toLowerCase()

  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid email address.',
    })
  }

  try {
    const user = await User.findOne({ email: normalizedEmail }).select('+password')
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      })
    }

    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        message: 'This account is inactive.',
      })
    }

    if (user.emailVerified === false) {
      return res.status(403).json({
        success: false,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before signing in.',
      })
    }

    const jwtSecret = process.env.JWT_SECRET
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is not configured.')
    }

    const token = jwt.sign(
      { sub: user.id, ver: user.authVersion || 0 },
      jwtSecret,
      { expiresIn: '7d' },
    )

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    })
  } catch (error) {
    console.error('User login failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to log in at this time.',
    })
  }
}

async function register(req, res) {
  const { name, email, password } = req.body || {}

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    !password.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: 'Name, email, and password are required.',
    })
  }

  const normalizedName = name.trim()
  const normalizedEmail = email.trim().toLowerCase()

  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid email address.',
    })
  }

  if (password.length < PASSWORD_MIN_LENGTH) {
    return res.status(400).json({
      success: false,
      message: 'Password must be at least 8 characters long.',
    })
  }

  try {
    const existingUser = await User.findOne({ email: normalizedEmail })
    if (existingUser) {
      await issueEmailVerification(existingUser)
      return sendRegistrationResponse(res)
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS)
    const user = await User.create({
      name: normalizedName,
      email: normalizedEmail,
      password: hashedPassword,
      emailVerified: false,
    })

    await issueEmailVerification(user)
    return sendRegistrationResponse(res)
  } catch (error) {
    if (error.code === 11000) {
      return sendRegistrationResponse(res)
    }

    console.error('User registration failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to register user at this time.',
    })
  }
}

function getCurrentUser(req, res) {
  return res.status(200).json({
    success: true,
    user: req.user,
  })
}

async function verifyEmail(req, res) {
  const { token } = req.body || {}
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(400).json({
      success: false,
      message: INVALID_VERIFICATION_TOKEN_MESSAGE,
    })
  }

  try {
    const user = await User.findOneAndUpdate(
      {
        emailVerificationTokenHash: hashToken(token),
        emailVerificationExpires: { $gt: new Date() },
        emailVerified: false,
      },
      {
        $set: { emailVerified: true },
        $unset: { emailVerificationTokenHash: 1, emailVerificationExpires: 1 },
      },
      { runValidators: true },
    )

    if (!user) {
      return res.status(400).json({
        success: false,
        message: INVALID_VERIFICATION_TOKEN_MESSAGE,
      })
    }

    return res.status(200).json({
      success: true,
      message: 'Email verified successfully. You can now sign in.',
    })
  } catch (error) {
    console.error('Email verification failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to verify this email at this time.',
    })
  }
}

async function resendVerification(req, res) {
  if (!emailService.isConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'Email verification is temporarily unavailable because email delivery is not configured.',
    })
  }

  const email = req.body?.email
  if (typeof email !== 'string' || !EMAIL_PATTERN.test(email.trim().toLowerCase())) {
    return sendVerificationResponse(res)
  }

  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() })
    if (user && user.isActive !== false) {
      await issueEmailVerification(user)
    }
    return sendVerificationResponse(res)
  } catch (error) {
    console.error('Verification email request failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to process the verification email request at this time.',
    })
  }
}

async function forgotPassword(req, res) {
  if (!emailService.isConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'Password recovery is temporarily unavailable because email delivery is not configured.',
    })
  }

  const email = req.body?.email
  if (typeof email !== 'string' || !EMAIL_PATTERN.test(email.trim().toLowerCase())) {
    return sendPasswordResetResponse(res)
  }

  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() })
    if (!user || user.isActive === false) {
      return sendPasswordResetResponse(res)
    }

    const token = randomBytes(32).toString('base64url')
    const tokenHash = hashToken(token)
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS)
    const updateResult = await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpires: expiresAt,
        },
      },
    )

    if (updateResult.matchedCount === 0) {
      return sendPasswordResetResponse(res)
    }

    const resetUrl = new URL('/reset-password', process.env.CLIENT_URL || 'http://localhost:5173')
    resetUrl.hash = new URLSearchParams({ token }).toString()

    try {
      await emailService.sendPasswordResetEmail({
        to: user.email,
        resetUrl: resetUrl.toString(),
      })
    } catch (error) {
      console.error('Password reset email delivery failed.', error.name)
      try {
        await User.updateOne(
          { _id: user._id, passwordResetTokenHash: tokenHash },
          { $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 } },
        )
      } catch (cleanupError) {
        console.error('Password reset token cleanup failed.', cleanupError.name)
      }
    }

    return sendPasswordResetResponse(res)
  } catch (error) {
    console.error('Password reset request failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to process the password recovery request at this time.',
    })
  }
}

async function resetPassword(req, res) {
  const { token, newPassword } = req.body || {}
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(400).json({
      success: false,
      message: INVALID_RESET_TOKEN_MESSAGE,
    })
  }
  if (!isValidNewPassword(newPassword)) {
    return res.status(400).json({
      success: false,
      message: PASSWORD_VALIDATION_MESSAGE,
    })
  }

  try {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS)
    const user = await User.findOneAndUpdate(
      {
        passwordResetTokenHash: hashToken(token),
        passwordResetExpires: { $gt: new Date() },
        isActive: { $ne: false },
      },
      {
        $set: { password: passwordHash },
        $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 },
        $inc: { authVersion: 1 },
      },
      { runValidators: true },
    )

    if (!user) {
      return res.status(400).json({
        success: false,
        message: INVALID_RESET_TOKEN_MESSAGE,
      })
    }

    return res.status(200).json({
      success: true,
      message: 'Password reset successfully. Please sign in with your new password.',
    })
  } catch (error) {
    console.error('Password reset failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to reset the password at this time.',
    })
  }
}

async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body || {}
  if (typeof currentPassword !== 'string' || !currentPassword) {
    return res.status(400).json({
      success: false,
      message: 'Current password is required.',
    })
  }
  if (!isValidNewPassword(newPassword)) {
    return res.status(400).json({
      success: false,
      message: PASSWORD_VALIDATION_MESSAGE,
    })
  }

  try {
    const user = await User.findById(req.user.id).select('+password')
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect.',
      })
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from the current password.',
      })
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS)
    const updateResult = await User.updateOne(
      { _id: user._id, password: user.password },
      {
        $set: { password: passwordHash },
        $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 },
        $inc: { authVersion: 1 },
      },
      { runValidators: true },
    )
    if (updateResult.modifiedCount !== 1) {
      return res.status(409).json({
        success: false,
        message: 'The password changed during this request. Please try again.',
      })
    }

    return res.status(200).json({
      success: true,
      message: 'Password changed successfully. Please sign in again.',
    })
  } catch (error) {
    console.error('Password change failed.', error.name)
    return res.status(500).json({
      success: false,
      message: 'Unable to change the password at this time.',
    })
  }
}

module.exports = {
  changePassword,
  forgotPassword,
  getCurrentUser,
  login,
  register,
  resendVerification,
  resetPassword,
  verifyEmail,
}

const mongoose = require('mongoose')

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['member', 'admin', 'owner'],
      default: 'member',
    },
    // Accounts predating verification stay accessible; registration explicitly sets false.
    emailVerified: {
      type: Boolean,
      default: true,
    },
    emailVerificationTokenHash: {
      type: String,
      select: false,
    },
    emailVerificationExpires: {
      type: Date,
      select: false,
    },
    authVersion: {
      type: Number,
      min: 0,
      default: 0,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      select: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
)

userSchema.index({ passwordResetTokenHash: 1 }, { sparse: true })
userSchema.index({ emailVerificationTokenHash: 1 }, { sparse: true })

module.exports = mongoose.model('User', userSchema)

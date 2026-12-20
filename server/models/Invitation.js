const mongoose = require('mongoose')

const invitationSchema = new mongoose.Schema(
  {
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      required: true,
    },
    inviteeEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    inviter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled', 'expired'],
      default: 'pending',
      required: true,
    },
    respondedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    respondedAt: Date,
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true },
)

invitationSchema.index(
  { team: 1, inviteeEmail: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } },
)
invitationSchema.index({ inviteeEmail: 1, status: 1, expiresAt: 1 })
invitationSchema.index({ team: 1, status: 1, expiresAt: 1, createdAt: -1 })
invitationSchema.index({ tokenHash: 1 }, { unique: true, sparse: true })

module.exports = mongoose.model('Invitation', invitationSchema)

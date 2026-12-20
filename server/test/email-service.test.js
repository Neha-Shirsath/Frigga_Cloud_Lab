const assert = require('node:assert/strict')
const test = require('node:test')
const { createEmailService } = require('../services/email.service')

test('email service sends password, verification, and invitation emails through configured SMTP', async () => {
  const sentMessages = []
  const transportOptions = []
  const mailer = {
    createTransport(options) {
      transportOptions.push(options)
      return {
        async sendMail(message) {
          sentMessages.push(message)
        },
      }
    },
  }
  const service = createEmailService({
    mailer,
    environment: {
      SMTP_HOST: 'mail.example.test',
      SMTP_PORT: '587',
      SMTP_USER: 'smtp-user',
      SMTP_PASSWORD: 'smtp-password',
      EMAIL_FROM: 'TeamSync <noreply@example.test>',
    },
  })

  assert.equal(service.isConfigured(), true)
  await service.sendPasswordResetEmail({
    to: 'user@example.test',
    resetUrl: 'https://teamsync.example.test/reset-password#token=test-reset-token',
  })
  await service.sendEmailVerificationEmail({
    to: 'user@example.test',
    verificationUrl: 'https://teamsync.example.test/verify-email#token=test-verification-token',
  })
  await service.sendTeamInvitationEmail({
    to: 'invitee@example.test',
    teamName: 'Design',
    inviterName: 'Team Owner',
    invitationUrl: 'https://teamsync.example.test/invitations/123#token=test-invitation-token',
    expiresAt: new Date('2027-01-01T00:00:00.000Z'),
  })

  assert.equal(transportOptions.length, 1)
  assert.deepEqual(transportOptions[0], {
    host: 'mail.example.test',
    port: 587,
    secure: false,
    auth: { user: 'smtp-user', pass: 'smtp-password' },
  })
  assert.equal(sentMessages.length, 3)
  assert.equal(sentMessages[0].to, 'user@example.test')
  assert.match(sentMessages[0].text, /test-reset-token/)
  assert.equal(Object.hasOwn(sentMessages[0], 'html'), false)
  assert.equal(sentMessages[1].subject, 'Verify your TeamSync email')
  assert.match(sentMessages[1].text, /test-verification-token/)
  assert.equal(sentMessages[2].to, 'invitee@example.test')
  assert.equal(sentMessages[2].subject, 'Invitation to join Design on TeamSync')
  assert.match(sentMessages[2].text, /Team Owner invited you/)
  assert.match(sentMessages[2].text, /test-invitation-token/)
  assert.match(sentMessages[2].text, /2027-01-01T00:00:00.000Z/)
})

test('email service fails explicitly when SMTP delivery is not configured', async () => {
  const service = createEmailService({ environment: {} })
  assert.equal(service.isConfigured(), false)
  await assert.rejects(
    service.sendPasswordResetEmail({ to: 'user@example.test', resetUrl: 'https://example.test/reset' }),
    (error) => error.code === 'SMTP_NOT_CONFIGURED',
  )
  await assert.rejects(
    service.sendEmailVerificationEmail({ to: 'user@example.test', verificationUrl: 'https://example.test/verify' }),
    (error) => error.code === 'SMTP_NOT_CONFIGURED',
  )
  await assert.rejects(
    service.sendTeamInvitationEmail({
      to: 'invitee@example.test',
      teamName: 'Design',
      inviterName: 'Owner',
      invitationUrl: 'https://example.test/invitations/123',
      expiresAt: new Date(),
    }),
    (error) => error.code === 'SMTP_NOT_CONFIGURED',
  )
})

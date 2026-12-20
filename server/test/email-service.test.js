const assert = require('node:assert/strict')
const test = require('node:test')
const { createEmailService } = require('../services/email.service')

test('email service sends reset instructions through configured SMTP', async () => {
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

  assert.equal(transportOptions.length, 1)
  assert.deepEqual(transportOptions[0], {
    host: 'mail.example.test',
    port: 587,
    secure: false,
    auth: { user: 'smtp-user', pass: 'smtp-password' },
  })
  assert.equal(sentMessages.length, 1)
  assert.equal(sentMessages[0].to, 'user@example.test')
  assert.match(sentMessages[0].text, /test-reset-token/)
  assert.equal(Object.hasOwn(sentMessages[0], 'html'), false)
})

test('email service fails explicitly when SMTP delivery is not configured', async () => {
  const service = createEmailService({ environment: {} })
  assert.equal(service.isConfigured(), false)
  await assert.rejects(
    service.sendPasswordResetEmail({ to: 'user@example.test', resetUrl: 'https://example.test/reset' }),
    (error) => error.code === 'SMTP_NOT_CONFIGURED',
  )
})

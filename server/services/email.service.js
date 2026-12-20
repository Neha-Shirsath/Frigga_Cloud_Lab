const nodemailer = require('nodemailer')
const { getSmtpConfiguration } = require('../config/environment')

function createEmailService({ mailer = nodemailer, environment = process.env } = {}) {
  let transport

  function getConfiguration() {
    return getSmtpConfiguration(environment)
  }

  function isConfigured() {
    const configuration = getConfiguration()
    return Boolean(
      configuration.host &&
      configuration.user &&
      configuration.password &&
      configuration.from,
    )
  }

  function getTransport(configuration) {
    if (!isConfigured()) {
      const error = new Error('SMTP is not configured.')
      error.code = 'SMTP_NOT_CONFIGURED'
      throw error
    }

    if (!transport) {
      transport = mailer.createTransport({
        host: configuration.host,
        port: configuration.port,
        secure: configuration.secure,
        auth: {
          user: configuration.user,
          pass: configuration.password,
        },
      })
    }

    return transport
  }

  async function sendPasswordResetEmail({ to, resetUrl }) {
    const configuration = getConfiguration()
    await getTransport(configuration).sendMail({
      from: configuration.from,
      to,
      subject: 'Reset your TeamSync password',
      text: [
        'We received a request to reset your TeamSync password.',
        `Use this link within 30 minutes: ${resetUrl}`,
        'If you did not request a password reset, you can ignore this email.',
      ].join('\n\n'),
    })
  }

  async function sendEmailVerificationEmail({ to, verificationUrl }) {
    const configuration = getConfiguration()
    await getTransport(configuration).sendMail({
      from: configuration.from,
      to,
      subject: 'Verify your TeamSync email',
      text: [
        'We received a request to verify this email address for TeamSync.',
        `Use this link within 24 hours: ${verificationUrl}`,
        'If you did not create a TeamSync account, you can ignore this email.',
      ].join('\n\n'),
    })
  }

  async function sendTeamInvitationEmail({
    to,
    teamName,
    inviterName,
    invitationUrl,
    expiresAt,
  }) {
    const configuration = getConfiguration()
    await getTransport(configuration).sendMail({
      from: configuration.from,
      to,
      subject: `Invitation to join ${teamName} on TeamSync`,
      text: [
        `${inviterName} invited you to join the TeamSync team "${teamName}".`,
        `Accept or reject the invitation here: ${invitationUrl}`,
        `This invitation expires at ${expiresAt.toISOString()}.`,
        'If you were not expecting this invitation, you can ignore this email.',
      ].join('\n\n'),
    })
  }

  return {
    isConfigured,
    sendEmailVerificationEmail,
    sendPasswordResetEmail,
    sendTeamInvitationEmail,
  }
}

module.exports = { ...createEmailService(), createEmailService }

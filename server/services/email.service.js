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

  async function sendPasswordResetEmail({ to, resetUrl }) {
    const configuration = getConfiguration()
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

    await transport.sendMail({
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

  return { isConfigured, sendPasswordResetEmail }
}

module.exports = { ...createEmailService(), createEmailService }

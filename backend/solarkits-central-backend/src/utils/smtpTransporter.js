const nodemailer = require('nodemailer');

/**
 * Returns the configured OTP/transactional sender email address.
 * Prioritizes FROM_EMAIL / SMTP_USER (otp@solarkits.in).
 */
const getOtpFromEmail = () => {
  return (
    process.env.FROM_EMAIL ||
    process.env.SMTP_USER ||
    process.env.NODEMAILER_USER ||
    process.env.EMAIL_USER ||
    'otp@solarkits.in'
  ).trim();
};

/**
 * Builds a formatted "From" header using the configured sender email.
 */
const getOtpFromHeader = (senderName = 'SolarKits') => {
  const name = (senderName || process.env.FROM_NAME || 'SolarKits').trim();
  return `"${name}" <${getOtpFromEmail()}>`;
};

/**
 * Creates a Nodemailer transporter configured from Hostinger/custom SMTP env vars
 * (falling back to NODEMAILER_* or EMAIL_* if SMTP_* is not set).
 */
const createSmtpTransporter = (extraOptions = {}) => {
  const host = (
    process.env.SMTP_HOST ||
    process.env.NODEMAILER_HOST ||
    'smtp.hostinger.com'
  ).trim();

  const port = parseInt(
    process.env.SMTP_PORT || process.env.NODEMAILER_PORT || '465',
    10
  );

  const secureEnv = process.env.SMTP_SECURE ?? process.env.NODEMAILER_SECURE;
  const secure =
    secureEnv !== undefined ? String(secureEnv).trim() === 'true' : port === 465;

  const user = (
    process.env.SMTP_USER ||
    process.env.NODEMAILER_USER ||
    process.env.EMAIL_USER ||
    ''
  ).trim();

  const pass = (
    process.env.SMTP_PASS ||
    process.env.NODEMAILER_PASS ||
    process.env.EMAIL_PASS ||
    ''
  ).trim();

  const transportConfig = {
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    ...extraOptions,
  };

  if (host.toLowerCase().includes('gmail')) {
    transportConfig.service = 'gmail';
  }

  return nodemailer.createTransport(transportConfig);
};

module.exports = {
  createSmtpTransporter,
  getOtpFromEmail,
  getOtpFromHeader,
};

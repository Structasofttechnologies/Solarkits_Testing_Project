const express = require('express')
const rateLimit = require('express-rate-limit')
const router = express.Router()

const auth_handler = require('../controller/auth.handler')

const cmsLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many login attempts from this IP. Please try again later.' }
})

const cmsOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many OTP requests from this IP. Please try again later.' }
})

router.get('/countries',auth_handler.get_active_countries)
router.post('/request-verify-account-otp', cmsOtpLimiter, auth_handler.request_verify_account_otp)
router.post('/request-forgot-password-otp', cmsOtpLimiter, auth_handler.request_forgot_password_otp)
router.post('/verify-otp', cmsOtpLimiter, auth_handler.verify_otp)
router.post('/set-passcode', cmsOtpLimiter, auth_handler.set_passcode)
router.post('/login', cmsLoginLimiter, auth_handler.login)   
router.post('/logout', auth_handler.logout)
router.get('/identify-user-panel',auth_handler.identify_user_panel)
router.post('/refresh-access-token',auth_handler.refresh_access_token)

module.exports = router
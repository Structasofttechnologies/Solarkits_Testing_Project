/**
 * Shared validation helpers for lead & EPC bulk imports across backend modules.
 * Detects malformed, typo, disposable, and placeholder emails/phones early.
 */

const PLACEHOLDER_TOKENS = new Set([
  'na', 'n/a', 'nil', 'none', 'null', '-', '.', '--', 'noemail', 'no-email', 'no_email',
  'notavailable', 'not_available', 'notprovided', 'test', 'testing', 'fake', 'dummy',
  'sample', 'asdf', 'qwerty', 'unknown', 'invalid', 'abc', 'xyz', '12345', '123456', '000000'
]);

const FAKE_OR_DISPOSABLE_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'example.in',
  'test.com', 'test.in', 'testing.com', 'fake.com', 'fakeemail.com', 'dummy.com',
  'sample.com', 'mailinator.com', 'guerrillamail.com', 'guerrillamail.org',
  'guerrillamailblock.com', 'tempmail.com', 'temp-mail.org', 'temp-mail.io',
  '10minutemail.com', 'yopmail.com', 'trashmail.com', 'throwawaymail.com',
  'getnada.com', 'dispostable.com', 'sharklasers.com', 'grr.la', 'maildrop.cc',
  'na.com', 'na.in', 'nil.com', 'none.com', 'noemail.com', 'email.com',
  'domain.com', 'company.com', 'abc.com', 'xyz.com', 'asd.com', 'qwe.com',
  'aaa.com', '123.com', 'invalid.com', 'localhost', 'localhost.localdomain'
]);

const TYPO_DOMAINS = new Set([
  'gmail.con', 'gmail.cm', 'gmail.co', 'gmail.om', 'gmial.com', 'gmai.com',
  'gamil.com', 'gnail.com', 'gmal.com', 'yaho.com', 'yahooo.com', 'yhoo.com',
  'hotmal.com', 'hotmai.com', 'outlok.com', 'outloo.com', 'redifmail.com', 'rediffmai.com'
]);

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.in', 'yahoo.co.in', 'hotmail.com',
  'outlook.com', 'live.com', 'rediffmail.com', 'icloud.com', 'protonmail.com'
]);

const TRIVIAL_MIRROR_DOMAINS = new Set(['admin', 'user', 'demo', 'no', 'info', 'mail', 'sales']);

const DUMMY_PHONES = new Set(['1234567890', '0123456789']);

const normalizeEmailInput = (val) =>
  String(val || '')
    .replace(/^Email\s*:\s*/i, '')
    .replace(/\[dot\]/gi, '.')
    .replace(/\[at\]/gi, '@')
    .replace(/^["'<]+|["'>]+$/g, '')
    .trim()
    .toLowerCase();

/**
 * Validates format and rejects placeholder, typo, and disposable emails.
 * @param {string} rawVal
 * @returns {{ valid: boolean, isEmpty: boolean, email: string, reason: string }}
 */
const validateLeadEmail = (rawVal) => {
  const clean = normalizeEmailInput(rawVal);
  if (!clean) {
    return { valid: false, isEmpty: true, email: '', reason: '' };
  }
  if (PLACEHOLDER_TOKENS.has(clean)) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Placeholder / fake email value' };
  }
  if (/\s/.test(clean) || clean.length > 254) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Invalid email format' };
  }
  const atParts = clean.split('@');
  if (atParts.length !== 2) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Invalid email format' };
  }

  const [local, domain] = atParts;
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Invalid email format' };
  }
  if (!/^[a-z0-9._%+&-]+$/.test(local)) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Invalid email characters' };
  }
  if (!domain || !domain.includes('.') || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Invalid email domain' };
  }

  const labels = domain.split('.');
  const tld = labels[labels.length - 1];
  const sld = labels[0];
  if (!/^[a-z]{2,24}$/.test(tld) || labels.some((l) => !l || l.startsWith('-') || l.endsWith('-') || !/^[a-z0-9-]+$/.test(l))) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Malformed email domain' };
  }
  if (labels.length === 2 && sld.length < 2) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Fake / invalid short domain' };
  }
  if (TYPO_DOMAINS.has(domain)) {
    return { valid: false, isEmpty: false, email: clean, reason: `Typo / invalid email domain (${domain})` };
  }
  if (FAKE_OR_DISPOSABLE_DOMAINS.has(domain)) {
    return { valid: false, isEmpty: false, email: clean, reason: `Fake / disposable domain (${domain})` };
  }
  if (FREE_WEBMAIL_DOMAINS.has(domain) && PLACEHOLDER_TOKENS.has(local)) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Fake / placeholder email address' };
  }
  if (local === sld && TRIVIAL_MIRROR_DOMAINS.has(local)) {
    return { valid: false, isEmpty: false, email: clean, reason: 'Fake / placeholder email address' };
  }

  return { valid: true, isEmpty: false, email: clean, reason: '' };
};

const isValidLeadEmail = (val) => validateLeadEmail(val).valid;

/**
 * Validates phone numbers and rejects repeated-digit or dummy numeric patterns.
 * @param {string} rawVal
 * @param {{ country?: string }} [options]
 * @returns {{ valid: boolean, isEmpty: boolean, digits: string, phone10: string, reason: string }}
 */
const validateLeadPhone = (rawVal, { country = 'india' } = {}) => {
  const digits = String(rawVal || '').replace(/\D/g, '');
  if (!digits) {
    return { valid: false, isEmpty: true, digits: '', phone10: '', reason: '' };
  }

  const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const checkStr = phone10 || digits;
  if (/^(\d)\1+$/.test(checkStr) || DUMMY_PHONES.has(phone10)) {
    return { valid: false, isEmpty: false, digits, phone10, reason: 'Fake / dummy mobile number' };
  }

  const isIndia = String(country || 'india').trim().toLowerCase() === 'india';
  if (isIndia) {
    if (!/^[6-9]\d{9}$/.test(phone10)) {
      return {
        valid: false,
        isEmpty: false,
        digits,
        phone10,
        reason: 'Invalid 10-digit Indian mobile number (must start 6-9)'
      };
    }
  } else if (digits.length < 7 || digits.length > 15) {
    return { valid: false, isEmpty: false, digits, phone10, reason: 'Mobile number must be 7-15 digits' };
  }

  return { valid: true, isEmpty: false, digits, phone10, reason: '' };
};

module.exports = {
  PLACEHOLDER_TOKENS,
  FAKE_OR_DISPOSABLE_DOMAINS,
  TYPO_DOMAINS,
  FREE_WEBMAIL_DOMAINS,
  normalizeEmailInput,
  validateLeadEmail,
  isValidLeadEmail,
  validateLeadPhone
};

/**
 * Shared validation & security helpers for Account Panel supplier payments.
 * Enforces payment-mode-specific UTR/Reference formats, character limits,
 * anti-dummy/test pattern detection, PI number format, amount/date bounds,
 * and cross-collection duplicate UTR checks.
 */

const UTR_RULES = {
  RTGS: {
    minLength: 16,
    maxLength: 22,
    regex: /^[A-Z0-9]{16,22}$/,
    requireDigits: true,
    label: 'RTGS UTR',
    example: 'ICICR52026120800012345',
    hint: '16 to 22 uppercase alphanumeric characters (must contain digits)',
  },
  NEFT: {
    minLength: 12,
    maxLength: 22,
    regex: /^[A-Z0-9]{12,22}$/,
    requireDigits: true,
    label: 'NEFT UTR',
    example: 'HDFCN261208123456',
    hint: '12 to 22 uppercase alphanumeric characters (must contain digits)',
  },
  IMPS: {
    minLength: 12,
    maxLength: 12,
    regex: /^\d{12}$/,
    requireDigits: true,
    label: 'IMPS RRN',
    example: '634218904512',
    hint: 'Exact 12-digit numeric RRN',
  },
  UPI: {
    minLength: 12,
    maxLength: 12,
    regex: /^\d{12}$/,
    requireDigits: true,
    label: 'UPI RRN',
    example: '412345678901',
    hint: 'Exact 12-digit numeric UPI RRN',
  },
  'ICICI eCollection': {
    minLength: 10,
    maxLength: 25,
    regex: /^[A-Z0-9]{10,25}$/,
    requireDigits: true,
    label: 'ICICI eCollection Ref',
    example: 'ICICECOL2026120801',
    hint: '10 to 25 uppercase alphanumeric characters (must contain digits)',
  },
  NetBanking: {
    minLength: 8,
    maxLength: 30,
    regex: /^[A-Z0-9-]{8,30}$/,
    requireDigits: true,
    label: 'NetBanking Reference',
    example: 'NB-20261208-9812',
    hint: '8 to 30 alphanumeric characters or hyphens (must contain digits)',
  },
  Card: {
    minLength: 8,
    maxLength: 30,
    regex: /^[A-Z0-9-]{8,30}$/,
    requireDigits: true,
    label: 'Card Auth/Reference',
    example: 'CARD-20261208-9812',
    hint: '8 to 30 alphanumeric characters or hyphens (must contain digits)',
  },
  Cash: {
    minLength: 4,
    maxLength: 25,
    regex: /^[A-Z0-9/-]{4,25}$/,
    requireDigits: true,
    label: 'Cash Voucher/Receipt Ref',
    example: 'CASH-2026-0041',
    hint: '4 to 25 alphanumeric characters, hyphens, or slashes (must contain digits)',
  },
};

const DUMMY_PATTERNS = [
  /^(TEST|DUMMY|SAMPLE|DEMO|FAKE|TEMP|CHECK|DEBUG|INVALID|NONE|NULL|NA|N\/A)/i,
  /^UTR123456/i,
  /^(ABC|XYZ|QWERTY|ASDF)/i,
  /^(.)\1+$/,
];

const SEQUENTIAL_RUNS = ['01234567890123456789', '98765432109876543210', '12345678901234567890'];

function normalizeUtr(raw) {
  return String(raw || '').replace(/\s+/g, '').toUpperCase();
}

function isDummyOrInvalidPattern(normalized, requireDigits = true) {
  if (!normalized) return 'UTR / Reference number is required.';

  for (const rx of DUMMY_PATTERNS) {
    if (rx.test(normalized)) {
      return 'Dummy, test, or repeated-character UTR numbers are not allowed.';
    }
  }

  const digitsOnly = normalized.replace(/\D/g, '');
  if (requireDigits && digitsOnly.length === 0) {
    return 'UTR / Reference number must contain numeric digits.';
  }

  if (digitsOnly.length >= 6) {
    for (const seq of SEQUENTIAL_RUNS) {
      if (seq.includes(digitsOnly)) {
        return 'Sequential placeholder digits are not allowed in UTR / Reference number.';
      }
    }
    if (/^(.)\1+$/.test(digitsOnly)) {
      return 'Repeated identical digits are not allowed in UTR / Reference number.';
    }
  }

  return null;
}

function validateUtrFormat(rawUtr, paymentMode) {
  const normalized = normalizeUtr(rawUtr);
  if (!normalized) {
    return { valid: false, normalized: '', error: 'UTR / Reference number is required.' };
  }

  const rule = UTR_RULES[paymentMode];
  if (!rule) {
    return { valid: false, normalized, error: `Unsupported payment mode: ${paymentMode || 'empty'}.` };
  }

  if (normalized.length < rule.minLength || normalized.length > rule.maxLength) {
    return {
      valid: false,
      normalized,
      error: `${rule.label} must be ${rule.minLength === rule.maxLength ? `exactly ${rule.minLength}` : `${rule.minLength}–${rule.maxLength}`} characters (got ${normalized.length}). Example: ${rule.example}`,
    };
  }

  if (!rule.regex.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: `Invalid ${rule.label} format. Expected ${rule.hint}. Example: ${rule.example}`,
    };
  }

  const dummyErr = isDummyOrInvalidPattern(normalized, rule.requireDigits);
  if (dummyErr) {
    return { valid: false, normalized, error: dummyErr };
  }

  return { valid: true, normalized, error: null };
}

function validatePiNumber(rawPi, { required = false } = {}) {
  const normalized = String(rawPi || '').trim().toUpperCase();
  if (!normalized) {
    if (required) {
      return { valid: false, normalized: '', error: 'Proforma Invoice (PI) Number is required.' };
    }
    return { valid: true, normalized: '', error: null };
  }

  if (normalized.length < 3 || normalized.length > 30) {
    return {
      valid: false,
      normalized,
      error: 'PI / Reference Number must be between 3 and 30 characters.',
    };
  }

  if (!/^[A-Z0-9][A-Z0-9/-]{2,29}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'PI / Reference Number can only contain letters, numbers, hyphens (-), and slashes (/) without spaces. Example: PI-2026-0041',
    };
  }

  for (const rx of DUMMY_PATTERNS) {
    if (rx.test(normalized)) {
      return {
        valid: false,
        normalized,
        error: 'Dummy or test PI numbers are not allowed.',
      };
    }
  }

  return { valid: true, normalized, error: null };
}

function validatePaymentAmount(rawAmount, { maxAmount = null } = {}) {
  const num = Number(rawAmount);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, value: 0, error: 'Payment amount must be a valid number greater than 0.' };
  }
  if (maxAmount !== null && num > maxAmount) {
    return {
      valid: false,
      value: num,
      error: `Payment amount (₹${num.toLocaleString('en-IN')}) exceeds allowed maximum (₹${maxAmount.toLocaleString('en-IN')}).`,
    };
  }
  return { valid: true, value: num, error: null };
}

function validatePaymentDate(rawDate) {
  if (!rawDate) {
    return { valid: false, date: null, error: 'Payment date is required.' };
  }
  const dateStr = String(rawDate).slice(0, 10);
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, date: null, error: 'Invalid payment date.' };
  }
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) && dateStr > todayIst) {
    return { valid: false, date: null, error: 'Payment date cannot be in the future.' };
  }
  return { valid: true, date: parsed, error: null };
}

async function checkDuplicateUtr(
  normalizedUtr,
  { PurchaseOrder, PurchaseIndent, excludePoId = null, excludePiId = null, excludeMilestone = null } = {}
) {
  if (!normalizedUtr) return { isDuplicate: false, conflictSource: null };

  const [existingPo, existingPi] = await Promise.all([
    PurchaseOrder
      ? PurchaseOrder.findOne(
          excludePoId
            ? { 'payment_details.reference_no': normalizedUtr, _id: { $ne: excludePoId } }
            : { 'payment_details.reference_no': normalizedUtr }
        ).select('po_number').lean()
      : Promise.resolve(null),
    PurchaseIndent
      ? PurchaseIndent.findOne({
          $or: [
            { 'payment.advance_payment.utr_number': normalizedUtr },
            { 'payment.balance_payment.utr_number': normalizedUtr },
            { 'payment.actual_payment.utr_number': normalizedUtr },
          ],
        })
          .select('pi_number payment.advance_payment.utr_number payment.balance_payment.utr_number payment.actual_payment.utr_number')
          .lean()
      : Promise.resolve(null),
  ]);

  if (existingPo) {
    return {
      isDuplicate: true,
      conflictSource: `Purchase Order ${existingPo.po_number || existingPo._id}`,
    };
  }

  if (existingPi) {
    const samePi = excludePiId && String(existingPi._id) === String(excludePiId);
    const advSame = existingPi.payment?.advance_payment?.utr_number === normalizedUtr;
    const balSame = existingPi.payment?.balance_payment?.utr_number === normalizedUtr;
    const actSame = existingPi.payment?.actual_payment?.utr_number === normalizedUtr;

    const isSelfOverwrite =
      samePi &&
      ((excludeMilestone === 'advance' && advSame && !balSame) ||
        (excludeMilestone === 'balance' && balSame && !advSame) ||
        (excludeMilestone === 'full' && actSame));

    if (!isSelfOverwrite) {
      return {
        isDuplicate: true,
        conflictSource: `Purchase Indent ${existingPi.pi_number || existingPi._id}`,
      };
    }
  }

  return { isDuplicate: false, conflictSource: null };
}

module.exports = {
  UTR_RULES,
  normalizeUtr,
  validateUtrFormat,
  validatePiNumber,
  validatePaymentAmount,
  validatePaymentDate,
  checkDuplicateUtr,
};

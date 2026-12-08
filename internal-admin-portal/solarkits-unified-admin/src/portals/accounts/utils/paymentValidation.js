/**
 * Frontend validation & input sanitization for Account Panel supplier payments.
 * Mirrors backend `account-panel/utils/paymentValidation.js` rules.
 */

export const UTR_RULES = {
  RTGS: {
    minLength: 16,
    maxLength: 22,
    regex: /^[A-Z0-9]{16,22}$/,
    allowedChars: /[^A-Z0-9]/g,
    requireDigits: true,
    label: "RTGS UTR",
    example: "ICICR52026120800012345",
    hint: "16–22 alphanumeric chars (must include digits)",
  },
  NEFT: {
    minLength: 12,
    maxLength: 22,
    regex: /^[A-Z0-9]{12,22}$/,
    allowedChars: /[^A-Z0-9]/g,
    requireDigits: true,
    label: "NEFT UTR",
    example: "HDFCN261208123456",
    hint: "12–22 alphanumeric chars (must include digits)",
  },
  IMPS: {
    minLength: 12,
    maxLength: 12,
    regex: /^\d{12}$/,
    allowedChars: /\D/g,
    requireDigits: true,
    label: "IMPS RRN",
    example: "634218904512",
    hint: "Exact 12-digit numeric RRN",
  },
  UPI: {
    minLength: 12,
    maxLength: 12,
    regex: /^\d{12}$/,
    allowedChars: /\D/g,
    requireDigits: true,
    label: "UPI RRN",
    example: "412345678901",
    hint: "Exact 12-digit numeric UPI RRN",
  },
  "ICICI eCollection": {
    minLength: 10,
    maxLength: 25,
    regex: /^[A-Z0-9]{10,25}$/,
    allowedChars: /[^A-Z0-9]/g,
    requireDigits: true,
    label: "ICICI eCollection Ref",
    example: "ICICECOL2026120801",
    hint: "10–25 alphanumeric chars (must include digits)",
  },
  NetBanking: {
    minLength: 8,
    maxLength: 30,
    regex: /^[A-Z0-9-]{8,30}$/,
    allowedChars: /[^A-Z0-9-]/g,
    requireDigits: true,
    label: "NetBanking Ref",
    example: "NB-20261208-9812",
    hint: "8–30 alphanumeric chars or hyphens (must include digits)",
  },
  Card: {
    minLength: 8,
    maxLength: 30,
    regex: /^[A-Z0-9-]{8,30}$/,
    allowedChars: /[^A-Z0-9-]/g,
    requireDigits: true,
    label: "Card Auth/Ref",
    example: "CARD-20261208-9812",
    hint: "8–30 alphanumeric chars or hyphens (must include digits)",
  },
  Cash: {
    minLength: 4,
    maxLength: 25,
    regex: /^[A-Z0-9/-]{4,25}$/,
    allowedChars: /[^A-Z0-9/-]/g,
    requireDigits: true,
    label: "Cash Voucher Ref",
    example: "CASH-2026-0041",
    hint: "4–25 alphanumeric chars, hyphens, or slashes (must include digits)",
  },
};

const DUMMY_PATTERNS = [
  /^(TEST|DUMMY|SAMPLE|DEMO|FAKE|TEMP|CHECK|DEBUG|INVALID|NONE|NULL|NA|N\/A)/i,
  /^UTR123456/i,
  /^(ABC|XYZ|QWERTY|ASDF)/i,
  /^(.)\1+$/,
];

const SEQUENTIAL_RUNS = [
  "01234567890123456789",
  "98765432109876543210",
  "12345678901234567890",
];

export function getUtrRule(paymentMode) {
  return UTR_RULES[paymentMode] || UTR_RULES.NEFT;
}

export function sanitizeUtrInput(raw, paymentMode) {
  const rule = getUtrRule(paymentMode);
  const cleaned = String(raw || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(rule.allowedChars, "");
  return cleaned.slice(0, rule.maxLength);
}

export function sanitizePiInput(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9/-]/g, "")
    .slice(0, 30);
}

export function validateUtrFormat(rawUtr, paymentMode) {
  const rule = UTR_RULES[paymentMode];
  const normalized = String(rawUtr || "").replace(/\s+/g, "").toUpperCase();

  if (!normalized) {
    return { valid: false, normalized: "", error: "UTR / Reference number is required." };
  }
  if (!rule) {
    return { valid: false, normalized, error: `Unsupported payment mode: ${paymentMode}` };
  }
  if (normalized.length < rule.minLength || normalized.length > rule.maxLength) {
    return {
      valid: false,
      normalized,
      error: `${rule.label} must be ${
        rule.minLength === rule.maxLength
          ? `exactly ${rule.minLength}`
          : `${rule.minLength}–${rule.maxLength}`
      } characters (${normalized.length}/${rule.maxLength}). e.g. ${rule.example}`,
    };
  }
  if (!rule.regex.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: `Invalid ${rule.label} format. ${rule.hint}. e.g. ${rule.example}`,
    };
  }

  for (const rx of DUMMY_PATTERNS) {
    if (rx.test(normalized)) {
      return {
        valid: false,
        normalized,
        error: "Dummy, test, or repeated-character UTR numbers are not allowed.",
      };
    }
  }

  const digitsOnly = normalized.replace(/\D/g, "");
  if (rule.requireDigits && digitsOnly.length === 0) {
    return {
      valid: false,
      normalized,
      error: "UTR / Reference number must include numeric digits.",
    };
  }
  if (digitsOnly.length >= 6) {
    for (const seq of SEQUENTIAL_RUNS) {
      if (seq.includes(digitsOnly)) {
        return {
          valid: false,
          normalized,
          error: "Sequential placeholder digits are not allowed in UTR / Reference number.",
        };
      }
    }
    if (/^(.)\1+$/.test(digitsOnly)) {
      return {
        valid: false,
        normalized,
        error: "Repeated identical digits are not allowed in UTR / Reference number.",
      };
    }
  }

  return { valid: true, normalized, error: null };
}

export function validatePiNumber(rawPi, { required = false } = {}) {
  const normalized = String(rawPi || "").trim().toUpperCase();
  if (!normalized) {
    if (required) {
      return { valid: false, normalized: "", error: "Proforma Invoice (PI) Number is required." };
    }
    return { valid: true, normalized: "", error: null };
  }
  if (normalized.length < 3 || normalized.length > 30) {
    return {
      valid: false,
      normalized,
      error: "PI Number must be 3–30 characters. e.g. PI-2026-0041",
    };
  }
  if (!/^[A-Z0-9][A-Z0-9/-]{2,29}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: "PI Number can only use letters, numbers, '-' or '/' (no spaces).",
    };
  }
  for (const rx of DUMMY_PATTERNS) {
    if (rx.test(normalized)) {
      return { valid: false, normalized, error: "Dummy or test PI numbers are not allowed." };
    }
  }
  return { valid: true, normalized, error: null };
}

export function validatePaymentDate(rawDate) {
  if (!rawDate) {
    return { valid: false, error: "Payment date is required." };
  }
  const todayStr = new Date().toLocaleDateString("en-CA");
  if (String(rawDate).slice(0, 10) > todayStr) {
    return { valid: false, error: "Payment date cannot be in the future." };
  }
  return { valid: true, error: null };
}

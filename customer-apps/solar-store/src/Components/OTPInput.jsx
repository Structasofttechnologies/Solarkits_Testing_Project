import { useEffect, useRef, useState } from "react";

const toSlots = (val, length) => {
  const normalized = String(val || "").replace(/[^0-9]/g, "").slice(0, length);
  return Array.from({ length }, (_, i) => normalized[i] || "");
};

export default function OTPInput({ length = 6, value, onChange, disabled = false }) {
  const inputs = useRef([]);
  const [slots, setSlots] = useState(() => toSlots(value, length));

  useEffect(() => {
    if (value === undefined) return;
    const normalized = String(value || "").replace(/[^0-9]/g, "").slice(0, length);
    setSlots((prev) => {
      if (prev.join("") === normalized) return prev;
      return toSlots(normalized, length);
    });
  }, [value, length]);

  const commitSlots = (nextSlots) => {
    setSlots(nextSlots);
    onChange?.(nextSlots.join(""));
  };

  const handleChange = (e, index) => {
    const digitsOnly = e.target.value.replace(/[^0-9]/g, "");
    const nextSlots = [...slots];

    if (!digitsOnly) {
      nextSlots[index] = "";
      commitSlots(nextSlots);
      return;
    }

    // Handle full OTP autofill (e.g. mobile SMS / email one-time-code)
    if (digitsOnly.length >= length) {
      const filled = toSlots(digitsOnly, length);
      commitSlots(filled);
      inputs.current[length - 1]?.focus();
      return;
    }

    // If box already had a digit and user typed another, pick the newly entered digit
    if (digitsOnly.length === 2 && slots[index]) {
      const newChar = digitsOnly[0] === slots[index] ? digitsOnly[1] : digitsOnly[0];
      nextSlots[index] = newChar;
      commitSlots(nextSlots);
      if (index < length - 1) inputs.current[index + 1]?.focus();
      return;
    }

    // Multi-character partial input starting at current index
    let lastIndex = index;
    for (let offset = 0; offset < digitsOnly.length && index + offset < length; offset++) {
      nextSlots[index + offset] = digitsOnly[offset];
      lastIndex = index + offset;
    }
    commitSlots(nextSlots);

    if (lastIndex < length - 1) {
      inputs.current[lastIndex + 1]?.focus();
    } else {
      inputs.current[lastIndex]?.focus();
    }
  };

  const handleKeyDown = (e, index) => {
    if (e.key === "Backspace") {
      if (slots[index]) {
        e.preventDefault();
        const nextSlots = [...slots];
        nextSlots[index] = "";
        commitSlots(nextSlots);
      } else if (index > 0) {
        e.preventDefault();
        const nextSlots = [...slots];
        nextSlots[index - 1] = "";
        commitSlots(nextSlots);
        inputs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < length - 1) {
      e.preventDefault();
      inputs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e, startIndex = 0) => {
    e.preventDefault();
    const raw = e.clipboardData.getData("text/plain") || e.clipboardData.getData("Text") || "";
    const pastedData = raw.replace(/[^0-9]/g, "").slice(0, length);
    if (!pastedData) return;

    const nextSlots = [...slots];
    const begin = pastedData.length === length ? 0 : startIndex;
    let lastIndex = begin;
    for (let offset = 0; offset < pastedData.length && begin + offset < length; offset++) {
      nextSlots[begin + offset] = pastedData[offset];
      lastIndex = begin + offset;
    }

    commitSlots(nextSlots);
    const nextFocus = Math.min(lastIndex + (pastedData.length < length ? 1 : 0), length - 1);
    inputs.current[nextFocus]?.focus();
  };

  return (
    <div className="flex justify-start gap-2">
      {Array.from({ length }).map((_, i) => (
        <input
          key={i}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          pattern="[0-9]*"
          value={slots[i]}
          ref={(el) => (inputs.current[i] = el)}
          disabled={disabled}
          onChange={(e) => handleChange(e, i)}
          onKeyDown={(e) => handleKeyDown(e, i)}
          onPaste={(e) => handlePaste(e, i)}
          className="
            w-10 h-10 text-center text-lg font-semibold
            rounded-lg border border-border
            text-text-primary bg-surface
            focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary
            transition hover:bg-surface-hover
            disabled:opacity-50 disabled:cursor-not-allowed
          "
        />
      ))}
    </div>
  );
}

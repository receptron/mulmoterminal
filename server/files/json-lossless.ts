// JSON.parse rounds a number to the nearest double — 1e-400 becomes 0, 9007199254740993 becomes
// 9007199254740992, 1e400 becomes Infinity (written back as null) — so a file holding such a number
// cannot be rewritten from its parsed value without changing the user's own data. Each number's
// source text is compared, as an exact decimal, with what JSON.stringify would write for it.

const DIGITS = /^\d+$/u;
const EXPONENT = /^[+-]?\d+$/u;

interface DecimalParts {
  sign: string;
  whole: string;
  fraction: string;
  exponent: number;
}

// Split by hand rather than with one pattern: an optional fraction and exponent in a single regex
// backtracks super-linearly on a long run of digits.
function decimalParts(text: string): DecimalParts | null {
  const sign = text.startsWith("-") ? "-" : "";
  const body = text.slice(sign.length);
  const e = body.search(/[eE]/u);
  const mantissa = e < 0 ? body : body.slice(0, e);
  const exponentText = e < 0 ? "0" : body.slice(e + 1);
  const dot = mantissa.indexOf(".");
  const whole = dot < 0 ? mantissa : mantissa.slice(0, dot);
  const fraction = dot < 0 ? "" : mantissa.slice(dot + 1);
  const valid = DIGITS.test(whole) && (dot < 0 || DIGITS.test(fraction)) && EXPONENT.test(exponentText);
  return valid ? { sign, whole, fraction, exponent: Number(exponentText) } : null;
}

/** A decimal in one spelling per value: `1.50`, `15e-1` and `1.5` all become `15e-1`. Null for text
 *  that is not a finite decimal (`Infinity`, `NaN`). */
export function canonicalDecimal(text: string): string | null {
  const parts = decimalParts(text);
  if (!parts) return null;
  const digits = [...`${parts.whole}${parts.fraction}`];
  const first = digits.findIndex((digit) => digit !== "0");
  if (first < 0) return "0";
  const last = digits.findLastIndex((digit) => digit !== "0");
  const scale = parts.exponent - parts.fraction.length + (digits.length - 1 - last);
  return `${parts.sign}${digits.slice(first, last + 1).join("")}e${scale}`;
}

const sourceOf = (context: unknown): string | null =>
  typeof context === "object" && context !== null && "source" in context && typeof context.source === "string" ? context.source : null;

const keepsItsValue = (value: number, source: string | null): boolean => {
  if (source === null) return false;
  const written = canonicalDecimal(JSON.stringify(value));
  return written !== null && written === canonicalDecimal(source);
};

/** The parsed value, or `null` when the text is not JSON or holds a number a rewrite would change. */
export function parseJsonIfLossless(text: string): { value: unknown } | null {
  let lossy = false;
  try {
    const value: unknown = JSON.parse(text, function (_key: string, parsed: unknown, ...rest: unknown[]) {
      if (typeof parsed === "number" && !keepsItsValue(parsed, sourceOf(rest[0]))) lossy = true;
      return parsed;
    });
    return lossy ? null : { value };
  } catch {
    return null;
  }
}

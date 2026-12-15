// JSON.parse turns 9007199254740993 into 9007199254740992 and 1e400 into Infinity (written back as
// null), so a file holding such a number cannot be rewritten from its parsed value without changing
// the user's own data. Refused rather than rewritten; a safe integer or any finite fraction passes.
const losesPrecision = (value: unknown): boolean =>
  typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)));

/** The parsed value, or `null` when the text is not JSON or holds a number a rewrite would change. */
export function parseJsonIfLossless(text: string): { value: unknown } | null {
  let lossy = false;
  try {
    const value: unknown = JSON.parse(text, (_key, parsed: unknown) => {
      if (losesPrecision(parsed)) lossy = true;
      return parsed;
    });
    return lossy ? null : { value };
  } catch {
    return null;
  }
}

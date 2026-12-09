import { describe, it, expect } from "vitest";
import { sanitizeTerminalLines } from "../../common/terminalLines";
import { seededRandom } from "../helpers/seededRandom";

const SEED = 3944;
const CASES = 5000;
const MAX_PIECES = 14;
// Pieces that cross every branch: line breaks of each kind, a tab, C0 and C1 bytes, a paste
// terminator, and whitespace that is not ASCII.
const PIECES = ["a", "b", " ", "\t", "\n", "\r", "\r\n", "\x1b", "[201~", "\x03", "\x00", "\x7f", "\x9b", "　", " ", "日"];
// eslint-disable-next-line no-control-regex -- intentional: the bytes the sanitizer must remove
const FORBIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/;

const generated = (): string[] => {
  const random = seededRandom(SEED);
  return Array.from({ length: CASES }, () => Array.from({ length: random.below(MAX_PIECES) }, () => random.pick(PIECES)).join(""));
};

const strippedLines = (text: string): string[] => text.split(/\r\n|\r|\n/).map((line) => line.replace(new RegExp(FORBIDDEN, "g"), ""));
const printable = (line: string): boolean => line.trim() !== "";

describe(`sanitizeTerminalLines over generated text (seed ${SEED})`, () => {
  it("keeps the printable span of the lines, each line stripped of control bytes and otherwise as written", () => {
    generated().forEach((text) => {
      const lines = strippedLines(text);
      const first = lines.findIndex(printable);
      const last = lines.map(printable).lastIndexOf(true);
      const expected = first === -1 ? "" : lines.slice(first, last + 1).join("\n");
      expect(sanitizeTerminalLines(text), JSON.stringify(text)).toBe(expected);
    });
  });

  it("leaves nothing that could end a bracketed paste or press a key, and is idempotent", () => {
    generated().forEach((text) => {
      const safe = sanitizeTerminalLines(text);
      expect(FORBIDDEN.test(safe), JSON.stringify(text)).toBe(false);
      expect(safe.includes("\r")).toBe(false);
      expect(sanitizeTerminalLines(safe)).toBe(safe);
    });
  });
});

// The `title` out of an agy annotation file — protobuf text format, `title:"..."`. Pure.
//
// The value is unescaped to BYTES before it is decoded: text format may write a non-ASCII
// character as octal escapes of its UTF-8 bytes (protobuf's C++ default), and decoding each escape
// as a character of its own would turn one CJK character into three Latin-1 ones.

const FIELD = "title";
const ESCAPE_RE = /\\(?:([0-7]{1,3})|x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|(.))/gs;

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", a: "\x07", b: "\b", f: "\f", v: "\v" };
const OCTAL = 8;
const HEX = 16;
const BYTE_MAX = 0xff;
const CODE_POINT_MAX = 0x10ffff;

const utf8 = (text: string): number[] => [...Buffer.from(text, "utf8")];

/** An escape's bytes, or null for a code point no character has — which makes the title unusable. */
function escapeBytes(octal?: string, hex?: string, u4?: string, u8?: string, other?: string): number[] | null {
  if (octal !== undefined) return [parseInt(octal, OCTAL) & BYTE_MAX];
  if (hex !== undefined) return [parseInt(hex, HEX)];
  const codePoint = u4 ?? u8;
  if (codePoint === undefined) return utf8(SIMPLE_ESCAPES[other ?? ""] ?? other ?? "");
  const value = parseInt(codePoint, HEX);
  return value <= CODE_POINT_MAX ? utf8(String.fromCodePoint(value)) : null;
}

/** One quoted string's body, escapes resolved, as UTF-8 bytes — or null when an escape names no character. */
function unescapedBytes(body: string): number[] | null {
  const bytes: number[] = [];
  let last = 0;
  for (const match of body.matchAll(ESCAPE_RE)) {
    const escaped = escapeBytes(match[1], match[2], match[3], match[4], match[5]);
    if (escaped === null) return null;
    bytes.push(...utf8(body.slice(last, match.index)), ...escaped);
    last = match.index + match[0].length;
  }
  bytes.push(...utf8(body.slice(last)));
  return bytes;
}

/** What follows `title` and its optional colon on the field's line, or null when no line holds it. */
function titleValue(text: string): string | null {
  for (const line of text.split("\n")) {
    const field = line.trimStart();
    if (!field.startsWith(FIELD)) continue;
    const rest = field.slice(FIELD.length).trimStart();
    if (rest.startsWith(":")) return rest.slice(1).trimStart();
    if (rest.startsWith('"') || rest.startsWith("'")) return rest;
  }
  return null;
}

/** Where the string opened at `start` closes, or -1 when the line ends first. */
function closingQuote(value: string, start: number): number {
  const quote = value[start];
  for (let i = start + 1; i < value.length; i += 1) {
    if (value[i] === "\\") i += 1;
    else if (value[i] === quote) return i;
  }
  return -1;
}

/** The bodies of the quoted strings a value is made of — adjacent strings concatenate, as in C. */
function quotedBodies(value: string): string[] | null {
  const bodies: string[] = [];
  let at = 0;
  while (value[at] === '"' || value[at] === "'") {
    const end = closingQuote(value, at);
    if (end < 0) return null;
    bodies.push(value.slice(at + 1, end));
    at = end + 1;
    while (value[at] === " " || value[at] === "\t") at += 1;
  }
  return bodies.length > 0 ? bodies : null;
}

/** The annotation's title, or null when the file names none (absent, empty, or not text format). */
export function antigravityAnnotationTitle(text: string): string | null {
  const value = titleValue(text);
  const bodies = value === null ? null : quotedBodies(value);
  const decoded = bodies?.map(unescapedBytes);
  if (!decoded || decoded.some((bytes) => bytes === null)) return null;
  const title = Buffer.from(decoded.flatMap((bytes) => bytes ?? []))
    .toString("utf8")
    .replace(/\s+/g, " ")
    .trim();
  return title || null;
}

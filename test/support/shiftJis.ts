// Shift_JIS bytes for test fixtures, found by decoding every two-byte code once (Node can decode
// Shift_JIS but not encode it). ASCII passes through; a character with no two-byte code becomes "?".
let table: Map<string, number[]> | null = null;

function twoByteCodes(): Map<string, number[]> {
  if (table) return table;
  const decoder = new TextDecoder("shift_jis");
  const codes = new Map<string, number[]>();
  for (let lead = 0x81; lead <= 0xfc; lead++)
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      const char = decoder.decode(new Uint8Array([lead, trail]));
      if (!codes.has(char)) codes.set(char, [lead, trail]);
    }
  table = codes;
  return codes;
}

export function shiftJis(text: string): Uint8Array {
  const codes = twoByteCodes();
  return new Uint8Array([...text].flatMap((char) => (char.charCodeAt(0) < 0x80 ? [char.charCodeAt(0)] : (codes.get(char) ?? [0x3f]))));
}

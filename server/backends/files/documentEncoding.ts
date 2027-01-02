// A document's encoding as its own byte order mark declares it. A browser believes the mark over the
// response's charset, so text read or added as UTF-8 in a UTF-16 page comes out as garbage.
type Encoding = "utf-16le" | "utf-16be" | "utf-8";

const UTF16_MARKS: readonly { encoding: Encoding; mark: Buffer }[] = [
  { encoding: "utf-16le", mark: Buffer.from([0xff, 0xfe]) },
  { encoding: "utf-16be", mark: Buffer.from([0xfe, 0xff]) },
];

const encodingOf = (head: Buffer): Encoding => UTF16_MARKS.find(({ mark }) => head.subarray(0, mark.length).equals(mark))?.encoding ?? "utf-8";

/** `text` as bytes that can follow a document starting with `head`. */
export function encodeLike(head: Buffer, text: string): Buffer {
  const encoding = encodingOf(head);
  if (encoding === "utf-8") return Buffer.from(text, "utf8");
  const littleEndian = Buffer.from(text, "utf16le");
  return encoding === "utf-16le" ? littleEndian : littleEndian.swap16();
}

/** A document's text. A UTF-16 one comes without its mark, so it can be sent on as UTF-8. */
export function decodeDocument(bytes: Buffer): string {
  const encoding = encodingOf(bytes);
  return encoding === "utf-8" ? bytes.toString("utf8") : new TextDecoder(encoding).decode(bytes);
}

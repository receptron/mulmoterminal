// Text to append to a document, in the encoding the document's own byte order mark declares. A browser
// believes the mark over the response's charset, so UTF-8 after a UTF-16 page is read as garbage.
const UTF16_LE_MARK = Buffer.from([0xff, 0xfe]);
const UTF16_BE_MARK = Buffer.from([0xfe, 0xff]);

/** `text` as bytes that can follow a document starting with `head`: UTF-16 after its mark, else UTF-8. */
export function encodeLike(head: Buffer, text: string): Buffer {
  const mark = head.subarray(0, UTF16_LE_MARK.length);
  if (mark.equals(UTF16_LE_MARK)) return Buffer.from(text, "utf16le");
  if (mark.equals(UTF16_BE_MARK)) return Buffer.from(text, "utf16le").swap16();
  return Buffer.from(text, "utf8");
}

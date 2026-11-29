// @vitest-environment node
import { describe, it, expect } from "vitest";
import { antigravityAnnotationTitle } from "../../../../server/agents/antigravity/antigravity-annotation-title.js";

// Bytes agy 1.5.13 wrote for `/rename 日本語 "引用" と\バックスラッシュ`: UTF-8 as-is, `"` and `\` escaped.
const REAL_RENAME = 'title:"日本語 \\"引用\\" と\\\\バックスラッシュ"';

describe("antigravityAnnotationTitle", () => {
  it("reads the file agy writes, a rename and its own title alike", () => {
    expect(antigravityAnnotationTitle(REAL_RENAME)).toBe('日本語 "引用" と\\バックスラッシュ');
    expect(antigravityAnnotationTitle('title:"Echo Command Execution"')).toBe("Echo Command Execution");
  });

  it("decodes octal escapes as UTF-8 bytes, not one character each", () => {
    // 日 is E6 97 A5, which protobuf's C++ writer emits as \346\227\245.
    expect(antigravityAnnotationTitle('title:"\\346\\227\\245 x"')).toBe("日 x");
    expect(antigravityAnnotationTitle('title:"\\xe6\\x97\\xa5"')).toBe("日");
  });

  it("resolves the other text-format escapes", () => {
    expect(antigravityAnnotationTitle('title:"a\\tb"')).toBe("a b");
    expect(antigravityAnnotationTitle('title:"it\\\'s"')).toBe("it's");
    expect(antigravityAnnotationTitle('title:"\\u65e5\\U0001F600"')).toBe("日\u{1F600}");
    expect(antigravityAnnotationTitle('title:"\\q"')).toBe("q");
  });

  it("joins adjacent strings and takes single quotes, as text format allows", () => {
    expect(antigravityAnnotationTitle("title: \"first \" 'second'")).toBe("first second");
    expect(antigravityAnnotationTitle("title:'only'")).toBe("only");
    // "Longer strings can be broken into several quoted strings on successive lines" (the spec).
    expect(antigravityAnnotationTitle('title:\n  "first "\r\n  "second"\nother:"x"')).toBe("first second");
    expect(antigravityAnnotationTitle('title: "only this"\nother:"x"')).toBe("only this");
  });

  it("finds the field among others and folds whitespace to one line", () => {
    expect(antigravityAnnotationTitle('pinned:true\n  title : "a\\n  b"\nother:"x"')).toBe("a b");
  });

  it("names nothing when there is no usable title", () => {
    for (const text of ["", "   ", 'title:""', 'title:"   "', 'subtitle:"no"', "title:unquoted", 'title:"unterminated', 'other:"title:\\"x\\""']) {
      expect(antigravityAnnotationTitle(text)).toBeNull();
    }
  });

  // An external file must never throw into the per-poll route: a code point no character has makes
  // the whole title unusable, so the row falls back instead of the request failing.
  it("names nothing, without throwing, for an escape past the last code point", () => {
    for (const text of ['title:"\\U00110000"', 'title:"ok \\UFFFFFFFF"', 'title:"a" "\\U7FFFFFFF"']) {
      expect(antigravityAnnotationTitle(text)).toBeNull();
    }
    expect(antigravityAnnotationTitle('title:"\\U0010FFFF"')).toBe("\u{10FFFF}");
  });

  it("reads past a byte-order mark and a CRLF line end", () => {
    expect(antigravityAnnotationTitle('\uFEFFtitle:"bom"\r\n')).toBe("bom");
  });

  it("does not read a title across a line break", () => {
    expect(antigravityAnnotationTitle('title:"broken\nacross"')).toBeNull();
  });
});

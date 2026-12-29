// @vitest-environment node
import { describe, expect, it } from "vitest";
import { rawDataText } from "../../../../server/session/pty/raw-data-text.js";

const TEXT = '{"type":"input","data":"日本語"}';
const BYTES = Buffer.from(TEXT, "utf8");
const INSIDE_A_CHARACTER = BYTES.indexOf(Buffer.from("日", "utf8")) + 1;

describe("rawDataText", () => {
  it("reads a Buffer", () => {
    expect(rawDataText(BYTES)).toBe(TEXT);
  });

  it("reads an ArrayBuffer", () => {
    expect(rawDataText(new Uint8Array(BYTES).buffer)).toBe(TEXT);
  });

  it("joins fragments before decoding, so a split character survives", () => {
    expect(rawDataText([BYTES.subarray(0, INSIDE_A_CHARACTER), BYTES.subarray(INSIDE_A_CHARACTER)])).toBe(TEXT);
  });

  it("reads empty frames as an empty string", () => {
    expect(rawDataText(Buffer.alloc(0))).toBe("");
    expect(rawDataText(new ArrayBuffer(0))).toBe("");
    expect(rawDataText([])).toBe("");
  });

  it("replaces bytes that are not UTF-8 as Buffer.toString does", () => {
    const invalid = Buffer.from([0xff, 0x41]);
    expect(rawDataText(invalid)).toBe(invalid.toString());
  });
});

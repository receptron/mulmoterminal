// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { createLineSplitter } from "../../../../server/infra/fs/line-splitter.js";
import { seededRandom, type SeededRandom } from "../../../helpers/seededRandom.js";

interface Split {
  lines: string[];
  remainder: string;
}

function split(chunks: Buffer[]): Split {
  const lines: string[] = [];
  const splitter = createLineSplitter((line) => lines.push(line.toString("utf8")));
  chunks.forEach((chunk) => splitter.push(chunk));
  return { lines, remainder: splitter.remainder().toString("utf8") };
}

/** What any chunking must produce: the content split on its newlines, the last piece left over. */
function wholeSplit(content: Buffer): Split {
  const pieces = content.toString("utf8").split("\n");
  return { lines: pieces.slice(0, -1), remainder: pieces[pieces.length - 1] };
}

// Newlines, ASCII, the bytes of a multi-byte character, and a carriage return.
const BYTES = [0x0a, 0x0a, 0x61, 0x7b, 0x22, 0xe3, 0x81, 0x82, 0x0d, 0x20];
const GENERATED_CASES = 5000;
const MAX_CONTENT_BYTES = 300;
const MAX_CHUNK_BYTES = 40;

function generatedCase(random: SeededRandom): { content: Buffer; chunks: Buffer[] } {
  const length = random.below(MAX_CONTENT_BYTES);
  const content = Buffer.from(Array.from({ length }, () => random.pick(BYTES)));
  const chunks: Buffer[] = [];
  for (let at = 0; at < length;) {
    const size = 1 + random.below(MAX_CHUNK_BYTES);
    chunks.push(content.subarray(at, at + size));
    at += size;
  }
  if (random.fraction() < 0.1) chunks.splice(random.below(chunks.length + 1), 0, Buffer.alloc(0));
  return { content, chunks };
}

describe("createLineSplitter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("yields nothing and leaves nothing for no input", () => {
    expect(split([])).toEqual({ lines: [], remainder: "" });
    expect(split([Buffer.alloc(0)])).toEqual({ lines: [], remainder: "" });
  });

  it("yields an empty line for each newline with nothing before it", () => {
    expect(split([Buffer.from("\n\n")])).toEqual({ lines: ["", ""], remainder: "" });
  });

  it("joins a line that spans many chunks", () => {
    const chunks = [..."abcdef"].map((ch) => Buffer.from(ch));
    expect(split([...chunks, Buffer.from("\nxy")])).toEqual({ lines: ["abcdef"], remainder: "xy" });
  });

  it("keeps a multi-byte character whose bytes fall in different chunks", () => {
    const bytes = Buffer.from("あ\n");
    expect(split([bytes.subarray(0, 1), bytes.subarray(1, 2), bytes.subarray(2)])).toEqual({ lines: ["あ"], remainder: "" });
  });

  it("does not keep a chunk's bytes alive through the line it leaves pending", () => {
    const chunk = Buffer.from("done\npend");
    const splitter = createLineSplitter(() => undefined);
    splitter.push(chunk);
    chunk.fill(0x7a);
    expect(splitter.remainder().toString("utf8")).toBe("pend");
  });

  // The pending line is joined once, when its newline arrives. Joining it on every chunk made the
  // work grow with the square of the line's length, which a timing test would only catch flakily.
  it("joins a line once however many chunks it spans", () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line.toString("utf8")));
    const concat = vi.spyOn(Buffer, "concat");
    Array.from({ length: 100 }, () => Buffer.from("a")).forEach((chunk) => splitter.push(chunk));
    splitter.push(Buffer.from("\n"));
    expect(lines).toEqual(["a".repeat(100)]);
    expect(concat).toHaveBeenCalledTimes(1);
  });

  it.each([1, 2, 3])("splits generated content as the whole content splits, in random chunks and in single bytes (seed %i)", (seed) => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_CASES }, () => generatedCase(random)).forEach(({ content, chunks }) => {
      expect(split(chunks)).toEqual(wholeSplit(content));
      expect(split([...content].map((byte) => Buffer.from([byte])))).toEqual(wholeSplit(content));
    });
  });
});

// Splitting a byte stream into lines when a line may span any number of chunks.
//
// The unfinished line is kept as a list of pieces and joined once, when its newline arrives.
// Re-joining it with every new chunk copies everything received so far each time, so the work
// grows with the SQUARE of a line's length, and one huge unterminated line stalls the read.

const NEWLINE = 0x0a;

export interface LineSplitter {
  /** Hand over the next chunk; every line it completes goes to `onLine`, without its newline. */
  push(chunk: Buffer): void;
  /** The bytes after the last newline so far: a line still waiting for its end. */
  remainder(): Buffer;
}

export function createLineSplitter(onLine: (line: Buffer) => void): LineSplitter {
  let pending: Buffer[] = [];
  let pendingBytes = 0;
  const complete = (head: Buffer): Buffer => (pending.length ? Buffer.concat([...pending, head], pendingBytes + head.length) : head);
  return {
    push(chunk) {
      let start = 0;
      for (let nl = chunk.indexOf(NEWLINE); nl !== -1; nl = chunk.indexOf(NEWLINE, start)) {
        onLine(complete(chunk.subarray(start, nl)));
        pending = [];
        pendingBytes = 0;
        start = nl + 1;
      }
      if (start === chunk.length) return;
      // Copied rather than kept as a view: a subarray pins the whole chunk it came from.
      pending.push(Buffer.from(chunk.subarray(start)));
      pendingBytes += chunk.length - start;
    },
    remainder: () => Buffer.concat(pending, pendingBytes),
  };
}

// @vitest-environment node
// A rollout that grows counts as a report of its session, with no turn boundary in what was added (#4387).
import { describe, it, expect, vi, afterAll } from "vitest";
import { appendFileSync, promises as fs, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readRolloutOf, trackCodexActivity } from "../../../../server/session/activity/codex-activity-track";

const ID = "66666666-6666-4666-8666-666666666666";
const record = `${JSON.stringify({ type: "event_msg", payload: { type: "token_count" } })}\n`;
const dir = mkdtempSync(path.join(tmpdir(), "codex-report-"));
const alive = { now: true };

afterAll(() => {
  alive.now = false;
  rmSync(dir, { recursive: true, force: true });
});

const track = (file: string, mode: { startAtEnd: boolean; restoreOpenTurn?: boolean }) => {
  const noteReport = vi.fn();
  const setWorking = vi.fn();
  trackCodexActivity(ID, file, mode, {
    setWorking,
    setWaiting: vi.fn(),
    raiseDialog: vi.fn(),
    setBackground: vi.fn(),
    publishPromptSubmitted: vi.fn(),
    noteReport,
    isActive: () => false,
    uiPort: "1",
    isAlive: () => alive.now,
    hooksComeHere: () => true,
  });
  return { noteReport, setWorking };
};

describe("a codex rollout that grows", () => {
  it("is reported for its session, with no turn boundary in it", async () => {
    const file = path.join(dir, "rollout.jsonl");
    writeFileSync(file, record);
    const { noteReport, setWorking } = track(file, { startAtEnd: true });
    // Again and again: an append that comes before the watch has taken the file's size is skipped as history.
    await vi.waitFor(
      () => {
        appendFileSync(file, record);
        expect(noteReport).toHaveBeenCalledWith(ID);
      },
      { timeout: 5000, interval: 200 },
    );
    expect(setWorking).not.toHaveBeenCalled();
  });

  it("is reported on a reattach for when it last grew, as nothing read it meanwhile", async () => {
    const file = path.join(dir, "left.jsonl");
    writeFileSync(file, record);
    const agoMs = 60_000;
    const grewAt = new Date(Date.now() - agoMs);
    utimesSync(file, grewAt, grewAt);
    const { noteReport } = track(file, { startAtEnd: true, restoreOpenTurn: true });
    await vi.waitFor(() => expect(noteReport).toHaveBeenCalledOnce());
    const [id, told] = noteReport.mock.calls[0];
    expect(id).toBe(ID);
    expect(told).toBeGreaterThanOrEqual(agoMs - 1000);
    expect(told).toBeLessThan(agoMs * 2);
  });
});

describe("a codex rollout replaced while it is read", () => {
  it("is read to the end as the file it was", async () => {
    const file = path.join(dir, "replaced.jsonl");
    writeFileSync(file, "first half, second half");
    const read = await readRolloutOf(file)(async (readSlice) => {
      const first = await readSlice(0, 12);
      renameSync(file, `${file}.old`);
      writeFileSync(file, "another file altogether");
      return [first, await readSlice(12, 23)];
    });
    expect(read).toEqual(["first half, ", "second half"]);
  });
});

describe("a codex rollout that cannot be read", () => {
  it.each([
    ["says which session is no longer followed, and why", "EIO", 1],
    ["says nothing when the file is gone", "ENOENT", 0],
  ])("%s", async (_name, code, lines) => {
    const file = path.join(dir, `${code}.jsonl`);
    writeFileSync(file, record);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const openFile = fs.open.bind(fs);
    // This file alone: the watchers of the tests before are still running, and read theirs.
    const open = vi.spyOn(fs, "open").mockImplementation(async (...args) => {
      if (args[0] === file) throw Object.assign(new Error(`${code}: no read`), { code });
      return openFile(...args);
    });
    try {
      track(file, { startAtEnd: true, restoreOpenTurn: true });
      await vi.waitFor(() => expect(open).toHaveBeenCalledWith(file, "r"));
      await new Promise((resolve) => setImmediate(resolve));
      const told = error.mock.calls.map(([line]) => String(line));
      expect(told).toHaveLength(lines);
      told.forEach((line) => [ID, file, "no read"].forEach((part) => expect(line).toContain(part)));
    } finally {
      open.mockRestore();
      error.mockRestore();
    }
  });
});

// @vitest-environment node
// A rollout that grows counts as a report of its session, with no turn boundary in what was added (#4387).
import { describe, it, expect, vi, afterEach } from "vitest";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { trackCodexActivity } from "../../../../server/session/activity/codex-activity-track";

const ID = "66666666-6666-4666-8666-666666666666";
const record = `${JSON.stringify({ type: "event_msg", payload: { type: "token_count" } })}\n`;
const dir = mkdtempSync(path.join(tmpdir(), "codex-report-"));
const alive = { now: true };

afterEach(() => {
  alive.now = false;
  rmSync(dir, { recursive: true, force: true });
});

describe("a codex rollout that grows", () => {
  it("is reported for its session, and what it already held is not", async () => {
    const file = path.join(dir, "rollout.jsonl");
    writeFileSync(file, record);
    const noteReport = vi.fn();
    const setWorking = vi.fn();
    trackCodexActivity(
      ID,
      file,
      { startAtEnd: true },
      {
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
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    appendFileSync(file, record);
    await vi.waitFor(() => expect(noteReport).toHaveBeenCalled(), { timeout: 5000 });
    expect(noteReport.mock.calls).toEqual([[ID]]);
    expect(setWorking).not.toHaveBeenCalled();
  });
});

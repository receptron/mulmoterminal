// @vitest-environment node
// The agent's own pane on psmux, by what psmux 3.4.0 and 3.3.8 were seen to answer.
import { afterAll, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome.js";
import type { Captured } from "../../../../server/infra/process/spawnCapture.js";

const reply = vi.hoisted(() => ({ now: { status: 0, stdout: "", stderr: "" } as Captured, args: [] as string[] }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, [first]: string[]): Captured => ({ status: first === "-V" ? 0 : 1, stdout: "tmux 3.4.0", stderr: "" }),
  spawnCaptureAsync: async (_file: string, args: string[]) => {
    reply.args = args;
    return reply.now;
  },
}));
const scratch = takeScratchHome("mt-psmux-pane-");
afterAll(() => scratch.release());
const { psmuxFirstPanePidsAsync } = await import("../../../../server/infra/process/tmux.js");

const [A, B] = ["11111111-2222-4333-8444-555555555555", "99999999-2222-4333-8444-555555555555"];
const answer = (...lines: string[]) => (reply.now = { status: 0, stdout: `${lines.join("\r\n")}\r\n`, stderr: "" });

it("is the pane that the session was created with, wherever it stands by now", async () => {
  answer(`5456 mt-${A} %5`, `7616 mt-${A} %1`, `5056 mt-${B} %1`, `5072 mt-${B} %11`);
  expect(await psmuxFirstPanePidsAsync()).toEqual(
    new Map([
      [A, [7616]],
      [B, [5056]],
    ]),
  );
  expect(reply.args.slice(-2)).toEqual(["-F", "#{pane_pid} #{session_name} #{pane_id}"]);
});

it("is none once that one has ended, whatever the user has open beside where it was", async () => {
  answer(`5456 mt-${A} %5`, `1460 mt-${A} %9`, "77 the-users-own %1");
  expect(await psmuxFirstPanePidsAsync()).toEqual(new Map([[A, []]]));
});

it("tells no sessions from a psmux that did not answer", async () => {
  reply.now = { status: 1, stdout: "", stderr: "protocol version mismatch" };
  expect(await psmuxFirstPanePidsAsync()).toBeNull();
});

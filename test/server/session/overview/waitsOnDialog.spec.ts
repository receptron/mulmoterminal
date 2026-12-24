// @vitest-environment node
// Whether the session a notice is about still waits for the user, while its background agents go on reporting (#4228).
import { afterAll, beforeEach, expect, it } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";
import type { HoldNoticeDeps } from "../../../../server/routes/holdNotice.js";
import type { ReviewLoop } from "../../../../server/routes/reviewLoop.js";

const home = takeScratchHome("waits-on-dialog-");
const { activity, activityStateHydrated, lastHookEvent } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
const { nextHookEvent } = await import("../../../../server/session/activity/activity-hook.js");
const { dialogMark, noteDialogHook } = await import("../../../../server/session/activity/dialog-record.js");
const { waitsOnDialog } = await import("../../../../server/session/overview/waitsOnDialog.js");
const { noticingHold } = await import("../../../../server/routes/reviewerHold.js");
const { NotTypedError } = await import("../../../../server/backends/remoteHost/terminalInput.js");
const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
afterAll(async () => {
  await whenSessionStatePersisted();
  home.release();
});

const REVIEWER = "11111111-2222-4333-8444-555555555571";
const FORM = { event: "Notification", notificationType: "elicitation_dialog" };
const FORM_ANSWERED = { event: "Notification", notificationType: "elicitation_response" };
const BACKGROUND_WORK = { event: "PostToolUse", toolName: "Bash", agentId: "background" };

let at = 0;
/** What the hook route records of one hook. */
const hook = (said: { event: string; notificationType?: string; toolName?: string; agentId?: string }): void => {
  at += 1;
  const next = nextHookEvent(lastHookEvent.get(REVIEWER), said.event, said.notificationType);
  if (next !== undefined) lastHookEvent.set(REVIEWER, next);
  noteDialogHook(REVIEWER, { ...said, at });
};
const waits = (): Promise<boolean> => waitsOnDialog(REVIEWER, async () => null);

beforeEach(() => {
  activity.delete(REVIEWER);
  lastHookEvent.delete(REVIEWER);
});

it("waits on a form until it is answered, whatever a background agent reports", async () => {
  expect(await waits()).toBe(false);
  hook(FORM);
  expect(await waits()).toBe(true);
  hook(BACKGROUND_WORK);
  expect(await waits()).toBe(true);
  hook(FORM_ANSWERED);
  expect(await waits()).toBe(false);
});

it("waits on the other form once one of two is answered", async () => {
  hook(FORM);
  hook({ ...FORM, agentId: "background" });
  hook({ ...FORM_ANSWERED, agentId: "background" });
  expect(await waits()).toBe(true);
  hook(FORM_ANSWERED);
  expect(await waits()).toBe(false);
});

it("goes by the newest hook where no dialog is on record", async () => {
  lastHookEvent.set(REVIEWER, "Notification");
  expect(await waits()).toBe(true);
});

it("keeps a notice that the reviewer waits, while a background agent of it works", async () => {
  const typed: string[] = [];
  const sleepers: (() => void)[] = [];
  let authorAway = true;
  const deps: HoldNoticeDeps = {
    openQuestion: async () => null,
    permissionPending: (session) => (session === REVIEWER ? waits() : false),
    holdMark: dialogMark,
    send: async (session, text, { blocked, isGivenUp }) => {
      if ((await blocked?.()) || isGivenUp?.() || authorAway) throw new NotTypedError(session);
      typed.push(text);
    },
    sleep: () => new Promise((resolve) => sleepers.push(resolve)),
  };
  const loop: ReviewLoop = { repo: "owner/repo", pr: 7, author: "author", reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 };
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  hook(FORM);
  await noticingHold(
    deps,
    loop,
    async () => "turn",
    () => false,
  )();
  await settle();
  hook(BACKGROUND_WORK);
  authorAway = false;
  sleepers.splice(0).forEach((wake) => wake());
  await settle();
  expect(typed).toHaveLength(1);
});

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
const { noteDialogHook, openDialogsOf } = await import("../../../../server/session/activity/dialog-record.js");
const { holdOnHost } = await import("../../../../server/session/overview/waitsOnDialog.js");
const { forgetUserInputClock, noteInput } = await import("../../../../server/session/write-to-session.js");
const { noteBox } = await import("../../../../server/session/left-in-box.js");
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
  noteDialogHook(REVIEWER, { ...said, at });
  const next = nextHookEvent(lastHookEvent.get(REVIEWER), said.event, said.notificationType, openDialogsOf(REVIEWER).length > 0);
  if (next !== undefined) lastHookEvent.set(REVIEWER, next);
};
let screen: string | null = null;
const hold = holdOnHost(async () => screen);
const waits = (): Promise<boolean> => hold.permissionPending(REVIEWER);

beforeEach(() => {
  screen = null;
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

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Has the reviewer's author told that it waits. `whileChecked` runs as the author's own input is looked at. */
async function notice(
  authorAway: () => boolean,
  whileChecked: () => void | Promise<void> = () => undefined,
): Promise<{ typed: string[]; again: () => Promise<void> }> {
  const typed: string[] = [];
  const sleepers: (() => void)[] = [];
  const deps: HoldNoticeDeps = {
    ...hold,
    openQuestion: async (session) => {
      if (session === "author") await whileChecked();
      return null;
    },
    send: async (session, text, { blocked, isGivenUp }) => {
      if ((await blocked?.()) || isGivenUp?.() || authorAway()) throw new NotTypedError(session);
      typed.push(text);
    },
    sleep: () => new Promise((resolve) => sleepers.push(resolve)),
    runsUnopened: () => false,
  };
  const loop: ReviewLoop = { repo: "owner/repo", pr: 7, author: "author", reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 };
  await noticingHold(
    deps,
    loop,
    async () => "turn",
    () => false,
    { refresh: async () => undefined, isKnown: () => true },
  )();
  await settle();
  const again = (): Promise<void> => {
    sleepers.splice(0).forEach((wake) => wake());
    return settle();
  };
  return { typed, again };
}

it("keeps a notice that the reviewer waits, while a background agent of it works", async () => {
  let authorAway = true;
  hook(FORM);
  const { typed, again } = await notice(() => authorAway);
  hook(BACKGROUND_WORK);
  authorAway = false;
  await again();
  expect(typed).toHaveLength(1);
});

it("keeps that notice back while text of the host's is left in the author's input box", async () => {
  hook(FORM);
  noteBox("author", true);
  const { typed, again } = await notice(() => false);
  expect(typed).toEqual([]);
  noteBox("author", false);
  await again();
  expect(typed).toHaveLength(1);
});

const INPUT_BOX = "\u276f \n  ? for shortcuts";

// No hook reports an Escape: only the key and the screen say that the prompt is gone.
it.each([
  ["a background agent's work", BACKGROUND_WORK],
  ["the notification of that prompt", { event: "Notification", notificationType: "permission_prompt" }],
])("tells of no prompt that the user has dismissed while the author's own input was looked at, with %s as the newest hook", async (_what, newest) => {
  at = Date.now() - 1000;
  hook({ event: "PermissionRequest", toolName: "Bash" });
  hook(newest);
  expect(await waits()).toBe(true);
  const { typed, again } = await notice(
    () => false,
    () => {
      if (screen === INPUT_BOX) return;
      screen = INPUT_BOX;
      noteInput(REVIEWER, "\u001b");
    },
  );
  await again();
  await again();
  expect(typed).toEqual([]);
  forgetUserInputClock(REVIEWER);
});

// The Escape came before the notice asked; the screen that shows it is read by somebody else meanwhile.
it("tells of no prompt that another read of the screen has found gone while the author's own input was looked at", async () => {
  at = Date.now() - 1000;
  hook({ event: "PermissionRequest", toolName: "Bash" });
  hook(BACKGROUND_WORK);
  noteInput(REVIEWER, "\u001b");
  const { typed, again } = await notice(
    () => false,
    async () => {
      screen = INPUT_BOX;
      expect(await waits()).toBe(false);
    },
  );
  await again();
  expect(typed).toEqual([]);
  forgetUserInputClock(REVIEWER);
});

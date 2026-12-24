// @vitest-environment node
// A new width while a permission prompt is open and a background agent goes on (#4213): the hooks of a real Claude Code
// session (2.1.358), in the order they came, through the hook route. It reports neither an Escape nor a No.
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import express from "express";
import { takeScratchHome } from "../../../support/scratchHome";
import { routeCall, jsonPost } from "../../../helpers/routeCall";
import { fakePtyEntry } from "../../../helpers/fakePtyEntry";

const home = takeScratchHome("width-hold-dialogs-");
const { activity, activityStateHydrated, lastHookEvent, ptys } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
const { mountHookRoute } = await import("../../../../server/routes/hook-routes.js");
const { createSessionLifecycle, holdsWidthNow } = await import("../../../../server/session/lifecycle.js");
const { waitsOnDialog } = await import("../../../../server/session/overview/waitsOnDialog.js");
const { forgetUserInputClock, noteInput } = await import("../../../../server/session/write-to-session.js");
const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
afterAll(async () => {
  await whenSessionStatePersisted();
  home.release();
});

const ID = "11111111-2222-4333-8444-555555555572";
const nothing = (): void => {};
const onWidthHoldEnded = vi.fn();
const lifecycle = createSessionLifecycle({
  publish: nothing,
  forgetTitle: nothing,
  sessionActivityPublisher: { publish: nothing, forget: nothing },
  workPhaseOf: () => null,
  forgetWorkPhase: nothing,
  forgetTerminalSize: nothing,
  forgetPaneMode: nothing,
  onWidthHoldEnded,
});
const app = express();
app.use(express.json());
mountHookRoute(app, {
  ...lifecycle,
  forgetTitle: nothing,
  noteTitleTurn: nothing,
  noteWorkPhase: nothing,
  maybeGenerateTitle: async () => {},
  recordToolCallStart: async () => {},
  recordToolCallEnd: async () => {},
  publishDirConfig: nothing,
  publishFileWrite: nothing,
  publishPromptSubmitted: nothing,
  publishQuestion: nothing,
  uiPort: "1",
});
const call = routeCall(app);
const hook = async (hook_event_name: string, more: Record<string, unknown> = {}): Promise<void> => {
  const { status } = await call("/api/hook", jsonPost({ session_id: ID, hook_event_name, ...more }));
  expect(status).toBe(200);
};
const TOUCH = { tool_name: "Bash", tool_input: { command: "touch marker-a" } };
const SLEEP = { tool_name: "Bash", tool_input: { command: "sleep 4" }, agent_id: "background" };
const backgroundGoesOn = async (): Promise<void> => {
  await hook("PreToolUse", { ...SLEEP, tool_use_id: "s1" });
  await hook("PostToolUse", { ...SLEEP, tool_use_id: "s1" });
};
const PROMPT = "Do you want to proceed?\n❯ 1. Yes\n  2. No";
const INPUT_BOX = "Interrupted\n❯ ";
const waits = (screen: string): Promise<boolean> => waitsOnDialog(ID, async () => screen);

beforeEach(async () => {
  [activity, lastHookEvent].forEach((map) => map.delete(ID));
  forgetUserInputClock(ID);
  ptys.set(ID, fakePtyEntry({ active: true }));
  onWidthHoldEnded.mockClear();
  await hook("UserPromptSubmit");
  await hook("PreToolUse", { ...TOUCH, tool_use_id: "m1" });
  expect(holdsWidthNow(ID)).toBe(true);
  await hook("PermissionRequest", TOUCH);
});

it("applies a new width as the prompt opens, and for as long as it is, whatever the background agent does", async () => {
  expect(onWidthHoldEnded).toHaveBeenCalledExactlyOnceWith(ID);
  await backgroundGoesOn();
  await hook("Notification", { notification_type: "permission_prompt" });
  await backgroundGoesOn();
  expect(holdsWidthNow(ID)).toBe(false);
  expect(await waits(PROMPT)).toBe(true);
});

it("holds it again once the call it was about has ended", async () => {
  await backgroundGoesOn();
  await hook("PostToolUse", { ...TOUCH, tool_use_id: "m1" });
  expect(holdsWidthNow(ID)).toBe(true);
  expect(await waits(PROMPT)).toBe(false);
});

it.each([
  ["with a background agent running", backgroundGoesOn],
  ["with none", async () => {}],
])("does not wait on a prompt that was denied, which no hook says, %s", async (_when, goesOn) => {
  await hook("Notification", { notification_type: "permission_prompt" });
  noteInput(ID, "\u001b");
  await goesOn();
  expect(await waits(INPUT_BOX)).toBe(false);
  // The turn it was about is over, so there is no reply to hold a width for.
  expect(holdsWidthNow(ID)).toBe(false);
  await hook("UserPromptSubmit");
  expect(holdsWidthNow(ID)).toBe(true);
});

// @vitest-environment node
// The notice that a reviewer waits for the user is told while it is true, and at no later time.
import { beforeEach, describe, expect, it } from "vitest";
import { noticingHold } from "../../../server/routes/reviewerHold.js";
import type { DeliveryDeps } from "../../../server/routes/deliverWhenFree.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { InputBlockedError, NotTypedError } from "../../../server/backends/remoteHost/terminalInput.js";

const [AUTHOR, REVIEWER] = ["author", "reviewer"];
const HELD = expect.stringMatching(/round 1 is paused/);

let loop: ReviewLoop;
let held: boolean;
let authorAway: boolean;
/** What happens once the send has begun, before it asks whether it may type. */
let beforePaste: () => void;
/** What happens between the paste and the Enter. */
let afterPaste: () => void;
let typed: string[];
let submitted: string[];
let sleepers: (() => void)[];

const deps: DeliveryDeps = {
  openQuestion: async () => null,
  textLeft: () => false,
  permissionPending: (session) => session === REVIEWER && held,
  send: async (session, text, { blocked }) => {
    beforePaste();
    if (await blocked?.()) throw new InputBlockedError();
    if (authorAway) throw new NotTypedError(session);
    typed.push(text);
    afterPaste();
    if (await blocked?.()) throw new InputBlockedError("", true);
    submitted.push(text);
  },
  sleep: () => new Promise((resolve) => sleepers.push(resolve)),
};

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const retry = async (): Promise<void> => {
  sleepers.splice(0).forEach((wake) => wake());
  await settle();
};
const poll = async (read: () => Promise<string>): Promise<void> => {
  expect(await read()).toBe("turn");
  await settle();
};
const reader = (): (() => Promise<string>) =>
  noticingHold(
    deps,
    loop,
    async () => "turn",
    () => false,
  );

beforeEach(() => {
  loop = { repo: "owner/repo", pr: 7, author: AUTHOR, reviewer: REVIEWER, workspace: null, rounds: [], running: true };
  [held, authorAway] = [true, true];
  beforePaste = () => {};
  afterPaste = () => {};
  [typed, submitted, sleepers] = [[], [], []];
});

describe("noticingHold, while the author takes no input", () => {
  it("tells it once the author does, and only once", async () => {
    const read = reader();
    await poll(read);
    await poll(read);
    expect(sleepers).toHaveLength(1);
    authorAway = false;
    await retry();
    await poll(read);
    expect(submitted).toEqual([HELD]);
  });

  it("tells nothing when the user answered the reviewer meanwhile, and tells its next hold once", async () => {
    const read = reader();
    await poll(read);
    held = false;
    authorAway = false;
    await retry();
    expect(typed).toEqual([]);
    held = true;
    await poll(read);
    await poll(read);
    expect(submitted).toEqual([HELD]);
  });

  it.each([
    ["the round ended", () => void Object.assign(loop, { running: false })],
    ["the next round runs on the same loop", () => void loop.rounds.push({ head: "a", verdict: "changes" })],
  ])("tells nothing once %s", async (_what, happen) => {
    await poll(reader());
    happen();
    authorAway = false;
    await retry();
    expect(typed).toEqual([]);
  });
});

it("does not take up an answered notice again when the reviewer is held once more", async () => {
  authorAway = false;
  beforePaste = () => {
    held = false;
  };
  const read = reader();
  await poll(read);
  expect(sleepers).toHaveLength(1);
  beforePaste = () => {};
  held = true;
  await poll(read);
  await retry();
  expect(submitted).toEqual([HELD]);
});

it("submits a notice that is in the box when the reviewer is answered", async () => {
  authorAway = false;
  afterPaste = () => {
    held = false;
  };
  await poll(reader());
  expect(submitted).toEqual([HELD]);
});

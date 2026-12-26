// @vitest-environment node
// The notice that a reviewer waits for the user is told while it is true, and at no later time.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELIVERY_ATTEMPTS } from "../../../server/routes/deliverWhenFree.js";
import { noticingHold } from "../../../server/routes/reviewerHold.js";
import type { HoldNoticeDeps } from "../../../server/routes/holdNotice.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { GivenUpError, InputBlockedError, NotTypedError } from "../../../server/backends/remoteHost/terminalInput.js";

const [AUTHOR, REVIEWER] = ["author", "reviewer"];
const HELD = expect.stringMatching(/round 1 is paused/);

let loop: ReviewLoop;
let held: boolean;
/** A dialog is open in the author's terminal too. */
let isAuthorHeld: boolean;
/** Whether the reviewer still runs can be told. */
let isKnown: boolean;
/** What is seen of it as that is asked. */
let asAsked: () => void;
let authorAway: boolean;
/** What happens once the send has begun, before it asks whether it may type. */
let beforePaste: () => void;
/** What happens between the paste and the Enter. */
let afterPaste: () => void;
/** What happens while the send looks at the author's screen, the last thing it does before it types. */
let whileLooking: () => void;
let mark: string;
/** Nobody waits for the reviewer any more. */
let isOver: boolean;
let typed: string[];
let submitted: string[];
let sleepers: (() => void)[];

const deps: HoldNoticeDeps = {
  openQuestion: async () => null,
  textLeft: () => false,
  permissionPending: (session) => (session === REVIEWER ? held : isAuthorHeld),
  runsUnopened: () => false,
  holdMark: (session) => `${session} ${mark}`,
  send: async (session, text, { blocked, isGivenUp }) => {
    beforePaste();
    if (await blocked?.()) throw new InputBlockedError();
    whileLooking();
    if (isGivenUp?.()) throw new GivenUpError(session);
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
    () => isOver,
    { refresh: async () => asAsked(), isKnown: () => isKnown },
  );

beforeEach(() => {
  loop = { repo: "owner/repo", pr: 7, author: AUTHOR, reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 };
  mark = "asked";
  whileLooking = () => {};
  [held, authorAway, isKnown, isOver, isAuthorHeld] = [true, true, true, false, false];
  asAsked = () => {};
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
    ["the next round runs on the same loop", () => void Object.assign(loop, { launches: 2 })],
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

it.each([
  [
    "the reviewer is answered",
    () => {
      held = false;
      mark = "answered";
    },
  ],
  ["the round ends", () => void Object.assign(loop, { running: false })],
])("types nothing when %s while the author's screen is looked at", async (_what, happen) => {
  authorAway = false;
  whileLooking = happen;
  await poll(reader());
  whileLooking = () => {};
  await retry();
  expect(typed).toEqual([]);
  expect(sleepers).toEqual([]);
});

it("is told a little later when the reviewer asks something else meanwhile", async () => {
  authorAway = false;
  whileLooking = () => {
    mark = "asked again";
  };
  await poll(reader());
  expect(typed).toEqual([]);
  whileLooking = () => {};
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

describe("while it cannot be told whether the reviewer still runs", () => {
  beforeEach(() => {
    [authorAway, isKnown] = [false, false];
  });

  it("tells nothing until it can", async () => {
    const read = reader();
    await poll(read);
    await retry();
    expect(typed).toEqual([]);
    isKnown = true;
    await retry();
    await poll(read);
    expect(submitted).toEqual([HELD]);
  });

  it("tells nothing when it is then seen to have ended", async () => {
    await poll(reader());
    asAsked = () => (isOver = true);
    isKnown = true;
    await retry();
    expect([typed, sleepers]).toEqual([[], []]);
  });

  it("tells nothing when that is so only since the reviewer was looked for", async () => {
    isKnown = true;
    whileLooking = () => (isKnown = false);
    await poll(reader());
    expect(typed).toEqual([]);
    whileLooking = () => {};
    isKnown = true;
    await retry();
    expect(submitted).toEqual([HELD]);
  });

  it("tells it later also when a dialog held the author at the same time", async () => {
    isAuthorHeld = true;
    const read = reader();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await poll(read);
    for (let attempt = 0; attempt < DELIVERY_ATTEMPTS; attempt += 1) await retry();
    logged.mockRestore();
    [isKnown, isAuthorHeld] = [true, false];
    await poll(read);
    expect(submitted).toEqual([HELD]);
  });

  it.each([
    ["after the last attempt was given up", () => undefined],
    ["while the last attempt is waited out", () => (isKnown = true)],
  ])("tells it later when that took longer than a line is offered for, and it can %s", async (_when, atTheLast) => {
    const read = reader();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await poll(read);
    for (let attempt = 1; attempt < DELIVERY_ATTEMPTS; attempt += 1) await retry();
    atTheLast();
    await retry();
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
    isKnown = true;
    await poll(read);
    await poll(read);
    expect(submitted).toEqual([HELD]);
  });
});

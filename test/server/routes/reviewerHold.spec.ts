// @vitest-environment node
// The notice that a reviewer waits for the user is told while it is true, and at no later time.
import { beforeEach, describe, expect, it } from "vitest";
import { noticingHold } from "../../../server/routes/reviewerHold.js";
import type { HoldNoticeDeps } from "../../../server/routes/holdNotice.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { GivenUpError, InputBlockedError, NotTypedError } from "../../../server/backends/remoteHost/terminalInput.js";

const [AUTHOR, REVIEWER] = ["author", "reviewer"];
const HELD = expect.stringMatching(/round 1 is paused/);

let loop: ReviewLoop;
let held: boolean;
let authorAway: boolean;
/** What happens once the send has begun, before it asks whether it may type. */
let beforePaste: () => void;
/** What happens between the paste and the Enter. */
let afterPaste: () => void;
/** What happens while the send looks at the author's screen, the last thing it does before it types. */
let whileLooking: () => void;
let mark: string;
let typed: string[];
let submitted: string[];
let sleepers: (() => void)[];

const deps: HoldNoticeDeps = {
  openQuestion: async () => null,
  textLeft: () => false,
  permissionPending: (session) => session === REVIEWER && held,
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
    () => false,
  );

beforeEach(() => {
  loop = { repo: "owner/repo", pr: 7, author: AUTHOR, reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 };
  mark = "asked";
  whileLooking = () => {};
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

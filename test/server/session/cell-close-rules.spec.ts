// @vitest-environment node
// When every grid is told a session's cell goes (#4073).
import { describe, it, expect } from "vitest";
import { announcesCellClose, sessionConfirmedGone } from "../../../server/session/cell-close-rules.js";

describe("announcesCellClose", () => {
  it.each([
    { agent: "claude", closeAsked: false, signalled: false, announces: true },
    { agent: "codex", closeAsked: false, signalled: false, announces: true },
    { agent: "claude", closeAsked: true, signalled: false, announces: false },
    { agent: "claude", closeAsked: false, signalled: true, announces: false },
    { agent: "shell", closeAsked: false, signalled: false, announces: false },
    { agent: "shell", closeAsked: true, signalled: false, announces: false },
  ] as const)("$agent with closeAsked=$closeAsked, direct signal death=$signalled announces: $announces", ({ agent, closeAsked, signalled, announces }) => {
    expect(announcesCellClose(agent, closeAsked, signalled)).toBe(announces);
  });
});

describe("sessionConfirmedGone", () => {
  const ID = "s-1";
  it.each([
    { name: "tmux answered without it", held: ["other"], gone: true },
    { name: "tmux answered with nothing at all", held: [], gone: true },
    { name: "tmux still holds it", held: ["other", ID], gone: false },
    // Whether the pty was direct does not matter: a same-id tmux survivor can outlive it.
    { name: "tmux could not be asked", held: null, gone: false },
  ])("$name → $gone", ({ held, gone }) => {
    expect(sessionConfirmedGone(held, ID)).toBe(gone);
  });

  it("matches the id exactly, not as a prefix", () => {
    expect(sessionConfirmedGone([`${ID}-x`], ID)).toBe(true);
  });
});

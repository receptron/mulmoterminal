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
    { name: "a direct pty, when tmux could not be asked", direct: true, held: null, gone: true },
    { name: "a direct pty tmux does not hold", direct: true, held: ["other"], gone: true },
    // A survivor in tmux can share a direct pty's id (a failed boot probe), and the kill may have failed.
    { name: "a direct pty whose id tmux still holds", direct: true, held: [ID], gone: false },
    { name: "tmux answered without it", direct: false, held: ["other"], gone: true },
    { name: "tmux answered with nothing at all", direct: false, held: [], gone: true },
    { name: "tmux still holds it", direct: false, held: ["other", ID], gone: false },
    { name: "tmux could not be asked", direct: false, held: null, gone: false },
  ])("$name → $gone", ({ direct, held, gone }) => {
    expect(sessionConfirmedGone(direct, held, ID)).toBe(gone);
  });

  it("matches the id exactly, not as a prefix", () => {
    expect(sessionConfirmedGone(false, [`${ID}-x`], ID)).toBe(true);
  });
});

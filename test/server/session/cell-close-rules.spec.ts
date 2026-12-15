// @vitest-environment node
// When every grid is told a session's cell goes (#4073).
import { describe, it, expect } from "vitest";
import { announcesCellClose, sessionConfirmedGone } from "../../../server/session/cell-close-rules.js";

describe("announcesCellClose", () => {
  it.each([
    { agent: "claude", closeAsked: false, announces: true },
    { agent: "codex", closeAsked: false, announces: true },
    { agent: "claude", closeAsked: true, announces: false },
    { agent: "shell", closeAsked: false, announces: false },
    { agent: "shell", closeAsked: true, announces: false },
  ] as const)("$agent with closeAsked=$closeAsked announces: $announces", ({ agent, closeAsked, announces }) => {
    expect(announcesCellClose(agent, closeAsked)).toBe(announces);
  });
});

describe("sessionConfirmedGone", () => {
  const ID = "s-1";
  it.each([
    { name: "a host without tmux, where the reap ended the pty itself", usable: false, held: null, gone: true },
    { name: "tmux answered without it", usable: true, held: ["other"], gone: true },
    { name: "tmux answered with nothing at all", usable: true, held: [], gone: true },
    { name: "tmux still holds it", usable: true, held: ["other", ID], gone: false },
    { name: "tmux could not be asked", usable: true, held: null, gone: false },
  ])("$name → $gone", ({ usable, held, gone }) => {
    expect(sessionConfirmedGone(usable, held, ID)).toBe(gone);
  });

  it("matches the id exactly, not as a prefix", () => {
    expect(sessionConfirmedGone(true, [`${ID}-x`], ID)).toBe(true);
  });
});

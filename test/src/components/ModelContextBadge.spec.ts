import { describe, it, expect, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import ModelContextBadge from "../../../src/components/ModelContextBadge.vue";
import { useContextChipDisplay } from "../../../src/composables/useContextChipDisplay";
import { hideHoverTip, useHoverTipState } from "../../../src/composables/useHoverTip";

// The reading is one choice for every cell, held at module scope: put it back after a test flips it.
afterEach(() => {
  const { contextDisplay, toggleContextDisplay } = useContextChipDisplay();
  if (contextDisplay.value !== "percent") toggleContextDisplay();
  hideHoverTip();
  localStorage.clear();
});

// Wiring only — which window a model has, and what the badge says when we cannot know, is decided
// in src/components/modelBadge.ts and tested in modelBadge.spec.ts without mounting anything.
function mountBadge(props: { agent?: "claude" | "codex"; model: string | null; contextTokens?: number; contextWindow?: number | null }) {
  return mount(ModelContextBadge, {
    props: {
      agent: props.agent ?? "claude",
      model: props.model,
      contextTokens: props.contextTokens ?? 0,
      contextWindow: props.contextWindow ?? null,
    },
  });
}

describe("ModelContextBadge", () => {
  // The reading moved from a `title` to the shared hover tip (#1235): the browser's tooltip could
  // not be made to appear promptly, and its one line had nowhere to put the full model name. What
  // the tip says is pinned in tipContent.spec.ts; what matters here is that the attribute is GONE,
  // or the old slow tooltip would surface a second time on top of the new one.
  it("renders the badge text and no longer carries a native tooltip", () => {
    const badge = mountBadge({ model: "claude-opus-4-20250514", contextTokens: 70_000 }).find('[data-testid="model-badge"]');
    expect(badge.text()).toBe("Opus · ctx 35%");
    expect(badge.attributes("title")).toBeUndefined();
  });

  it("renders nothing when the model is unknown/null (no transcript model yet)", () => {
    expect(mountBadge({ model: null, contextTokens: 1000 }).find('[data-testid="model-badge"]').exists()).toBe(false);
  });

  // The badge sits ON a header the directory may paint with its own `headerColor`, so its ink has
  // to name --cell-header-fg before the theme's dim — the literal chain, not just the constant,
  // since the variable is the contract with cellHeaderStyle.ts. It named `text-dim` outright and
  // went unreadable on a saturated header (#1591).
  it("takes the directory's header text colour, falling back to the theme's dim", () => {
    const badge = mountBadge({ model: "claude-opus-4-20250514", contextTokens: 70_000 }).find('[data-testid="model-badge"]');
    expect(badge.classes()).toContain("text-[var(--cell-header-fg,var(--text-dim))]");
  });

  // A codex cell: the window comes from the rollout rather than the substring table, which knows
  // no OpenAI model at all — without it this would read `gpt-5.5` with no percentage (#1465).
  it("reads the percentage off the window the agent reported", () => {
    const badge = mountBadge({ agent: "codex", model: "gpt-5.5", contextTokens: 64_600, contextWindow: 258_400 });
    expect(badge.find('[data-testid="model-badge"]').text()).toBe("gpt-5.5 · ctx 25%");
  });

  // #3878: a click switches between how full the context is and how much is left, for every cell.
  it("switches to the tokens left on a click, and back on the next", async () => {
    const first = mountBadge({ model: "claude-opus-4-20250514", contextTokens: 70_000 });
    const second = mountBadge({ agent: "codex", model: "gpt-5.5", contextTokens: 64_600, contextWindow: 258_400 });
    const badge = first.get('[data-testid="model-badge"]');
    await badge.trigger("click");
    expect(badge.text()).toBe("Opus · ctx 130k left");
    expect(second.get('[data-testid="model-badge"]').text()).toBe("gpt-5.5 · ctx 194k left");
    expect(localStorage.getItem("cellContextChipDisplay")).toBe("remaining");
    await badge.trigger("click");
    expect(badge.text()).toBe("Opus · ctx 35%");
  });

  // Inside a button, so the header's own click handler does not take it as a zoom.
  it("is a button, so a click on it does not zoom the cell", () => {
    const badge = mountBadge({ model: "claude-opus-4-20250514", contextTokens: 70_000 }).get('[data-testid="model-badge"]');
    expect(badge.element.tagName).toBe("BUTTON");
    expect(badge.attributes("type")).toBe("button");
  });

  // A keyboard press fires no pointerdown, so the tip opened by focus is still up after the toggle:
  // its last line has to offer the OTHER reading now, not the one just switched to.
  it("redraws an open tip so its hint names the reading not on screen", async () => {
    const badge = mountBadge({ model: "claude-opus-4-20250514", contextTokens: 70_000 }).get('[data-testid="model-badge"]');
    const { tip } = useHoverTipState();
    const lastLine = () => tip.value?.content.at(-1)?.head;
    await badge.trigger("focusin");
    expect(lastLine()).toBe("Click to show the tokens left");
    await badge.trigger("click");
    expect(lastLine()).toBe("Click to show how full the context is");
    expect(tip.value?.content.some((section) => section.head === "130,000 left")).toBe(true);
  });

  it("does not open a tip that was closed when the click landed", async () => {
    const badge = mountBadge({ model: "claude-opus-4-20250514", contextTokens: 70_000 }).get('[data-testid="model-badge"]');
    await badge.trigger("click");
    expect(useHoverTipState().tip.value).toBeNull();
  });
});

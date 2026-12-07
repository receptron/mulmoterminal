import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { PublishTextStatus } from "../../../plugins/editVideo/publishTextStatus";

const PublishText = (await import("../../../plugins/editVideo/PublishText.vue")).default;

const clips = [{ start: 0, end: 1, speed: 1 }];
const done: PublishTextStatus = { state: "done", textPath: "/v/talk.edited.youtube.md", text: "## タイトル案\n- one", clips };

const shown = (status: PublishTextStatus | null, canWrite = true, stale = false) => mount(PublishText, { props: { status, canWrite, stale } });
const testid = (name: string) => `[data-testid="edit-video-publish${name}"]`;

describe("PublishText", () => {
  it("is not there before a render with captions, nor with nothing asked", () => {
    expect(shown(null, false).find(testid("")).exists()).toBe(false);
    expect(shown({ state: "idle" }, false).find(testid("")).exists()).toBe(false);
  });

  it("offers the button for a captioned render, and asks to start", async () => {
    const wrapper = shown(null);
    await wrapper.find(testid("-start")).trigger("click");
    expect(wrapper.emitted("start")).toHaveLength(1);
  });

  it("while writing, says so and offers Stop instead of the button", async () => {
    const wrapper = shown({ state: "writing", clips });
    expect(wrapper.find(testid("-start")).exists()).toBe(false);
    expect(wrapper.find(testid("-message")).exists()).toBe(true);
    await wrapper.find(testid("-cancel")).trigger("click");
    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });

  it("shows the written text and its path, and says when it is of an earlier edit", () => {
    const fresh = shown(done);
    expect(fresh.find<HTMLTextAreaElement>(testid("-text")).element.value).toBe(done.text);
    expect(fresh.find(testid("-path")).text()).toBe("/v/talk.edited.youtube.md");
    expect(fresh.find(testid("-stale")).exists()).toBe(false);
    expect(shown(done, false, true).find(testid("-stale")).exists()).toBe(true);
    expect(shown(done, false, true).find(testid("-start")).exists()).toBe(false);
  });

  it.each<PublishTextStatus>([
    { state: "failed", error: "the model answered no JSON" },
    { state: "unavailable", missing: ["claude"] },
    { state: "blocked", reason: "rendering" },
    { state: "blocked", reason: "noTranscript" },
    { state: "cancelled" },
  ])("says why for %j, even with no button", (status) => {
    const message = shown(status, false).find(testid("-message"));
    expect(message.exists()).toBe(true);
    expect(message.text()).not.toContain("editVideo.");
  });
});

import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import type { AttentionStatus } from "../../../src/components/attentionStatus";

const ReplyFilesStrip = (await import("../../../src/components/ReplyFilesStrip.vue")).default;

interface Asked {
  urls: string[];
  answer: (files: unknown) => void;
}

function serve(initial: unknown): Asked {
  const asked: Asked = { urls: [], answer: () => {} };
  let files = initial;
  asked.answer = (next) => (files = next);
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    asked.urls.push(String(input));
    return new Response(JSON.stringify({ files }), { status: 200 });
  }) as typeof fetch;
  return asked;
}

type Props = { sessionId: string | null; agent: string | null; status: AttentionStatus | null };
const mountStrip = async (props: Props) => {
  const w = mount(ReplyFilesStrip, { props, global: { plugins: [i18n] } });
  await flushPromises();
  return w;
};
const chips = (w: Awaited<ReturnType<typeof mountStrip>>) => w.findAll('[data-testid="reply-file"]');

afterEach(() => vi.restoreAllMocks());

describe("the strip of the last reply's files", () => {
  it("asks for the pane cell's session and shows each file by its name", async () => {
    const asked = serve(["/proj/out/page.html", "/tmp/clip.mp4"]);
    const w = await mountStrip({ sessionId: "s1", agent: "codex", status: "idle" });
    expect(asked.urls).toEqual(["/api/transcript/last-turn-files?session=s1&agent=codex"]);
    expect(chips(w).map((chip) => chip.text())).toEqual(["page.html", "clip.mp4"]);
    expect(chips(w)[0]?.attributes("data-tip")).toBe("/proj/out/page.html");
  });

  it("opens nothing by itself, and hands a clicked file to the pane", async () => {
    serve(["/proj/out/page.html"]);
    const w = await mountStrip({ sessionId: "s1", agent: null, status: "idle" });
    expect(w.emitted("open")).toBeUndefined();
    await chips(w)[0]?.trigger("click");
    expect(w.emitted("open")).toEqual([["/proj/out/page.html"]]);
  });

  it("reads again when the turn ends, and not on other changes", async () => {
    const asked = serve([]);
    const w = await mountStrip({ sessionId: "s1", agent: null, status: "idle" });
    await w.setProps({ status: "working" });
    await flushPromises();
    expect(asked.urls).toHaveLength(1);
    asked.answer(["/proj/a.md"]);
    await w.setProps({ status: "done" });
    await flushPromises();
    expect(asked.urls).toHaveLength(2);
    expect(chips(w).map((chip) => chip.text())).toEqual(["a.md"]);
    await w.setProps({ status: "idle" });
    await flushPromises();
    expect(asked.urls).toHaveLength(2);
  });

  it("reads again for another session, and from the refresh button", async () => {
    const asked = serve(["/proj/a.md"]);
    const w = await mountStrip({ sessionId: "s1", agent: null, status: null });
    await w.setProps({ sessionId: "s2" });
    await flushPromises();
    await w.find('[data-testid="reply-files-refresh"]').trigger("click");
    await flushPromises();
    expect(asked.urls).toEqual([
      "/api/transcript/last-turn-files?session=s1",
      "/api/transcript/last-turn-files?session=s2",
      "/api/transcript/last-turn-files?session=s2",
    ]);
  });

  it("shows nothing and asks nothing without a session", async () => {
    const asked = serve(["/proj/a.md"]);
    const w = await mountStrip({ sessionId: null, agent: null, status: null });
    expect(asked.urls).toEqual([]);
    expect(w.find('[data-testid="reply-files-strip"]').exists()).toBe(false);
  });

  it("clears what one session showed when the pane moves to a cell with none", async () => {
    serve(["/proj/a.md"]);
    const w = await mountStrip({ sessionId: "s1", agent: null, status: null });
    await w.setProps({ sessionId: null });
    await flushPromises();
    expect(w.find('[data-testid="reply-files-strip"]').exists()).toBe(false);
  });

  it("keeps only strings from the answer", async () => {
    serve(["/proj/a.md", 7, null, { path: "/x" }]);
    const w = await mountStrip({ sessionId: "s1", agent: null, status: null });
    expect(chips(w).map((chip) => chip.text())).toEqual(["a.md"]);
  });

  it("keeps the newer session's answer when an older one lands last", async () => {
    const releases: Array<() => void> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const files = String(input).includes("s1") ? ["/old/a.md"] : ["/new/b.md"];
      await new Promise<void>((resolve) => releases.push(resolve));
      return new Response(JSON.stringify({ files }), { status: 200 });
    }) as typeof fetch;
    const w = mount(ReplyFilesStrip, { props: { sessionId: "s1", agent: null, status: null }, global: { plugins: [i18n] } });
    await flushPromises();
    await w.setProps({ sessionId: "s2" });
    await flushPromises();
    releases[1]?.();
    await flushPromises();
    releases[0]?.();
    await flushPromises();
    expect(chips(w).map((chip) => chip.text())).toEqual(["b.md"]);
  });

  it("keeps the refresh button when there are no files, and finds the first one with it", async () => {
    const asked = serve([]);
    const w = await mountStrip({ sessionId: "s1", agent: "grok", status: null });
    expect(chips(w)).toHaveLength(0);
    expect(w.find('[data-testid="reply-files-none"]').exists()).toBe(true);
    asked.answer(["/proj/first.md"]);
    await w.find('[data-testid="reply-files-refresh"]').trigger("click");
    await flushPromises();
    expect(chips(w).map((chip) => chip.text())).toEqual(["first.md"]);
  });

  it("clears the last cell's files the moment the source changes, and asks once", async () => {
    const urls: string[] = [];
    const pending: Array<() => void> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      if (urls.length > 1) await new Promise<void>((resolve) => pending.push(resolve));
      return new Response(JSON.stringify({ files: ["/A/a.md"] }), { status: 200 });
    }) as typeof fetch;
    const w = await mountStrip({ sessionId: "A", agent: null, status: "working" });
    expect(chips(w)).toHaveLength(1);
    await w.setProps({ sessionId: "B", status: "idle" });
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
    expect(urls).toEqual(["/api/transcript/last-turn-files?session=A", "/api/transcript/last-turn-files?session=B"]);
  });

  it("reads again when only the agent changes", async () => {
    const asked = serve([]);
    const w = await mountStrip({ sessionId: "s1", agent: "claude", status: null });
    await w.setProps({ agent: "codex" });
    await flushPromises();
    expect(asked.urls).toEqual(["/api/transcript/last-turn-files?session=s1&agent=claude", "/api/transcript/last-turn-files?session=s1&agent=codex"]);
  });

  it("shows nothing for another session after a failed read", async () => {
    const asked = serve(["/A/a.md"]);
    const w = await mountStrip({ sessionId: "A", agent: null, status: null });
    globalThis.fetch = vi.fn(async () => Promise.reject(new Error("offline"))) as typeof fetch;
    await w.setProps({ sessionId: "B" });
    await flushPromises();
    expect(asked.urls).toHaveLength(1);
    expect(chips(w)).toHaveLength(0);
  });

  it("drops what the pane cannot show", async () => {
    serve(["/proj/a.md", "/proj/notes.rst"]);
    const w = await mountStrip({ sessionId: "s1", agent: null, status: null });
    expect(chips(w).map((chip) => chip.text())).toEqual(["a.md"]);
  });
});

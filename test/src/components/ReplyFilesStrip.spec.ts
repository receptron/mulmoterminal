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

  it("reports what it rendered for its session, and nothing once unmounted (#4065)", async () => {
    serve(["/proj/a.md", "/proj/b.html"]);
    const reports: unknown[][] = [];
    const w = mount(ReplyFilesStrip, {
      props: { sessionId: "s1", agent: null, status: null, onShown: (...report: unknown[]) => reports.push(report) },
      global: { plugins: [i18n] },
    });
    await flushPromises();
    expect(reports.at(-1)).toEqual(["s1", ["/proj/a.md", "/proj/b.html"]]);
    w.unmount();
    expect(reports.at(-1)).toEqual([null, []]);
  });

  it("shares one answer per session with every other reader, the later read winning (#4065)", async () => {
    const asked = serve(["/proj/old.md"]);
    const other = await mountStrip({ sessionId: "shared", agent: null, status: null });
    const w = await mountStrip({ sessionId: "shared", agent: null, status: null });
    asked.answer(["/proj/new.md"]);
    await w.find('[data-testid="reply-files-refresh"]').trigger("click");
    await flushPromises();
    expect(chips(other).map((chip) => chip.text())).toEqual(["new.md"]);
    asked.answer([]);
    await other.find('[data-testid="reply-files-refresh"]').trigger("click");
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
  });

  it("keeps a later read's answer when an earlier one for the same session lands after it (#4065)", async () => {
    const releases: Array<() => void> = [];
    let answer = ["/proj/first.md"];
    globalThis.fetch = vi.fn(async () => {
      const files = answer;
      await new Promise<void>((resolve) => releases.push(resolve));
      return new Response(JSON.stringify({ files }), { status: 200 });
    }) as typeof fetch;
    const w = mount(ReplyFilesStrip, { props: { sessionId: "race", agent: null, status: null }, global: { plugins: [i18n] } });
    await flushPromises();
    answer = ["/proj/second.md"];
    await w.find('[data-testid="reply-files-refresh"]').trigger("click");
    await flushPromises();
    releases[1]?.();
    await flushPromises();
    releases[0]?.();
    await flushPromises();
    expect(chips(w).map((chip) => chip.text())).toEqual(["second.md"]);
  });

  it("does not show a late read from an earlier visit to the same session (#4065)", async () => {
    const releases: Array<() => void> = [];
    let answer = ["/proj/old.md"];
    globalThis.fetch = vi.fn(async () => {
      const files = answer;
      await new Promise<void>((resolve) => releases.push(resolve));
      return new Response(JSON.stringify({ files }), { status: 200 });
    }) as typeof fetch;
    const w = mount(ReplyFilesStrip, { props: { sessionId: "revisit", agent: null, status: null }, global: { plugins: [i18n] } });
    await flushPromises();
    await w.setProps({ sessionId: "elsewhere" });
    await flushPromises();
    answer = ["/proj/new.md"];
    await w.setProps({ sessionId: "revisit" });
    await flushPromises();
    releases[0]?.();
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
    releases[2]?.();
    await flushPromises();
    expect(chips(w).map((chip) => chip.text())).toEqual(["new.md"]);
  });

  it("publishes only the newest read: an older one landing while it is pending or after it failed shows nothing (#4065)", async () => {
    const settle: Array<{ resolve: () => void; reject: () => void }> = [];
    let answer = ["/proj/old.md"];
    globalThis.fetch = vi.fn(async () => {
      const files = answer;
      await new Promise<void>((resolve, reject) => settle.push({ resolve, reject: () => reject(new Error("offline")) }));
      return new Response(JSON.stringify({ files }), { status: 200 });
    }) as typeof fetch;
    const w = mount(ReplyFilesStrip, { props: { sessionId: "superseded", agent: null, status: "working" }, global: { plugins: [i18n] } });
    await flushPromises();
    answer = ["/proj/new.md"];
    await w.setProps({ status: "done" });
    await flushPromises();
    settle[0]?.resolve();
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
    settle[1]?.reject();
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
  });

  it("does not bring back an earlier visit's answer when the read for this visit fails (#4065)", async () => {
    const settle: Array<{ resolve: () => void; reject: () => void }> = [];
    globalThis.fetch = vi.fn(async () => {
      await new Promise<void>((resolve, reject) => settle.push({ resolve, reject: () => reject(new Error("offline")) }));
      return new Response(JSON.stringify({ files: ["/proj/earlier.md"] }), { status: 200 });
    }) as typeof fetch;
    const w = mount(ReplyFilesStrip, { props: { sessionId: "cached", agent: null, status: null }, global: { plugins: [i18n] } });
    await flushPromises();
    settle[0]?.resolve();
    await flushPromises();
    expect(chips(w).map((chip) => chip.text())).toEqual(["earlier.md"]);
    await w.setProps({ sessionId: "away" });
    await flushPromises();
    await w.setProps({ sessionId: "cached" });
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
    settle[2]?.reject();
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
  });

  it("shows nothing when the newer read fails before an older one lands (#4065)", async () => {
    const settle: Array<{ resolve: () => void; reject: () => void }> = [];
    globalThis.fetch = vi.fn(async () => {
      await new Promise<void>((resolve, reject) => settle.push({ resolve, reject: () => reject(new Error("offline")) }));
      return new Response(JSON.stringify({ files: ["/proj/old.md"] }), { status: 200 });
    }) as typeof fetch;
    const w = mount(ReplyFilesStrip, { props: { sessionId: "reversed", agent: null, status: "working" }, global: { plugins: [i18n] } });
    await flushPromises();
    await w.setProps({ status: "done" });
    await flushPromises();
    settle[1]?.reject();
    await flushPromises();
    settle[0]?.resolve();
    await flushPromises();
    expect(chips(w)).toHaveLength(0);
  });
});

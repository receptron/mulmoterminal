// SEATS LEFT (sharedapp#143), as the pane hands them to the page on screen: what the server put on
// THAT page rides in the state message, and a page the server put none on is sent no key at all —
// which the page reads as unknown, rather than as a host that says every collection is full.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { until } from "../../helpers/hopUntil";
import { connect, mountPreview } from "../../helpers/previewFrame";

const payload = (page: Record<string, unknown>) => ({
  declared: true,
  ok: true,
  preview: {
    aid: "aid-1",
    submit: {},
    pages: [{ id: "public", html: "<h1>Sign up</h1>", audience: "public", ...page }],
    publicFace: "open",
    fromLiveApp: false,
    generatedForm: false,
    datasets: { "public:public": {} },
    unreadable: [],
    warnings: [],
  },
});

/** The preview read, answering each body in turn (the last one from then on). */
const serving = (...bodies: unknown[]) => {
  const fetcher = vi.fn(() => {
    const body = bodies.length > 1 ? bodies.shift() : bodies[0];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};

/** The record stream, as the pane opens it — so a test can say a counter moved. */
const streams: { send: (data: string) => void }[] = [];
class FakeStream {
  public onmessage: ((event: MessageEvent<string>) => void) | null = null;
  public constructor() {
    streams.push({ send: (data) => this.onmessage?.(new MessageEvent("message", { data })) });
  }
  public close(): void {}
}

const stateOf = async (answers: Record<string, unknown>[]) => {
  const found = () => answers.find((answer) => answer.type === "mc-public-view:state");
  await until(() => found() !== undefined, "a state message");
  return found() ?? {};
};

beforeEach(() => {
  streams.length = 0;
  vi.stubGlobal("EventSource", FakeStream);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the seats the pane hands the page", () => {
  it("are the ones the server put on the page on screen", async () => {
    serving(payload({ seats: { entries: 3 } }));
    const { answers } = await connect(await mountPreview());
    expect((await stateOf(answers)).seats).toEqual({ entries: 3 });
  });

  it("follow the counters: a move re-reads the preview and the page is sent the new number", async () => {
    const fetcher = serving(payload({ seats: { entries: 3 } }), payload({ seats: { entries: 2 } }));
    const { answers } = await connect(await mountPreview());
    expect((await stateOf(answers)).seats).toEqual({ entries: 3 });
    const reads = fetcher.mock.calls.length;
    streams[0]?.send(JSON.stringify({ seatsMoved: "entries" }));
    const latest = () => answers.filter((answer) => answer.type === "mc-public-view:state").at(-1);
    await until(() => JSON.stringify(latest()?.seats) === JSON.stringify({ entries: 2 }), "the state with the new seats");
    expect(fetcher.mock.calls.length).toBeGreaterThan(reads);
  });

  it("answer a burst of moves with one re-read and one after it, not one each", async () => {
    const fetcher = serving(payload({ seats: { entries: 3 } }), payload({ seats: { entries: 1 } }));
    const { answers } = await connect(await mountPreview());
    expect((await stateOf(answers)).seats).toEqual({ entries: 3 });
    const reads = fetcher.mock.calls.length;
    for (let move = 0; move < 5; move += 1) streams[0]?.send(JSON.stringify({ seatsMoved: "entries" }));
    const latest = () => answers.filter((answer) => answer.type === "mc-public-view:state").at(-1);
    await until(() => JSON.stringify(latest()?.seats) === JSON.stringify({ entries: 1 }), "the state with the new seats");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetcher.mock.calls.length - reads).toBeLessThanOrEqual(2);
  });

  it("are no key at all for a page the server put none on", async () => {
    serving(payload({}));
    const { answers } = await connect(await mountPreview());
    expect("seats" in (await stateOf(answers))).toBe(false);
  });
});

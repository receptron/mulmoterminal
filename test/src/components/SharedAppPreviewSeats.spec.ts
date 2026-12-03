// SEATS LEFT (sharedapp#143), as the pane hands them to the page on screen: what the server put on
// THAT page rides in the state message, and a page the server put none on is sent no key at all —
// which the page reads as unknown, rather than as a host that says every collection is full.
import { describe, it, expect, vi, afterEach } from "vitest";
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

const serving = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(body) })),
  );

const stateOf = async (answers: Record<string, unknown>[]) => {
  const found = () => answers.find((answer) => answer.type === "mc-public-view:state");
  await until(() => found() !== undefined, "a state message");
  return found() ?? {};
};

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

  it("are no key at all for a page the server put none on", async () => {
    serving(payload({}));
    const { answers } = await connect(await mountPreview());
    expect("seats" in (await stateOf(answers))).toBe(false);
  });
});

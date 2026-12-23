// A question put with askUser, on the Overview (#4229).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { AskedQuestion } from "../../../../common/askUser";
import type { Overview } from "../../../../common/overview";

const draw = vi.hoisted(() => vi.fn());
vi.mock("../../../../src/components/overview/drawFigure", () => ({ drawFigure: draw }));

const OverviewPane = (await import("../../../../src/components/overview/OverviewPane.vue")).default;

const question = (id: string, over: Partial<AskedQuestion> = {}): AskedQuestion => ({
  id,
  session: "s1",
  askedAtMs: 1,
  status: "open",
  decision: "Which side?",
  background: "The <b>button</b> is new.",
  options: [
    { label: "Left", consequence: "Near the title" },
    { label: "Right", consequence: "Near the end" },
  ],
  recommended: 1,
  reason: "It is read last",
  figure: null,
  ...over,
});
const listing = (...asked: AskedQuestion[]): Overview => ({
  waiting: asked.map((one) => ({ session: one.session, project: "me/app", title: "Add a button", question: null, answerable: true, asked: one })),
  projects: [],
});

let served: Overview;
let reply: () => Response | Promise<Response>;
let posts: { url: string; body: unknown }[];
const refused = (reason: string) => () => new Response(JSON.stringify({ reason }), { status: 409 });

beforeEach(() => {
  draw.mockReset().mockResolvedValue(null);
  posts = [];
  reply = () => new Response("{}");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") return new Response(JSON.stringify(served));
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      return reply();
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const shown = async (asked: AskedQuestion) => {
  served = listing(asked);
  const wrapper = mount(OverviewPane);
  await flushPromises();
  return wrapper;
};

describe("AskedCard", () => {
  it("shows all that is needed to decide, as text, with the recommended choice marked", async () => {
    const wrapper = await shown(question("q-show"));
    expect(wrapper.get("[data-testid=asked-decision]").text()).toBe("Which side?");
    expect(wrapper.text()).toContain("The <b>button</b> is new.");
    const [left, right] = wrapper.findAll("[data-testid=asked-option]");
    expect(left?.text()).toBe("LeftNear the title");
    expect(right?.text()).toContain("Recommended");
    expect(right?.text()).toContain("It is read last");
  });

  it("sends the choice for that question, once, and leaves with it", async () => {
    const wrapper = await shown(question("q-once"));
    served = listing();
    const right = wrapper.findAll("[data-testid=asked-option]")[1];
    await Promise.all([right?.trigger("click"), right?.trigger("click")]);
    await flushPromises();
    expect(posts).toEqual([{ url: "/api/asked/s1/answer", body: { id: "q-once", option: 1 } }]);
    expect(wrapper.find("[data-testid=asked-decision]").exists()).toBe(false);
  });

  it("keeps the words that did not arrive, over leaving for the terminal and coming back", async () => {
    const wrapper = await shown(question("q-words"));
    await wrapper.get("[data-testid=asked-words]").setValue("The middle");
    reply = refused("undelivered");
    served = listing(question("q-words", { status: "undelivered" }));
    await wrapper.get("[data-testid=asked-send-words]").trigger("click");
    await flushPromises();
    expect(posts[0]?.body).toEqual({ id: "q-words", words: "The middle" });
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("was not typed in");
    wrapper.unmount();
    const again = await shown(question("q-words", { status: "undelivered" }));
    expect(again.get<HTMLTextAreaElement>("[data-testid=asked-words]").element.value).toBe("The middle");
    expect(again.get("[data-testid=asked-problem]").text()).toContain("was not typed in");
  });

  it.each([
    ["no reply comes", () => Promise.reject(new Error("offline"))],
    ["the reply says nothing it knows", () => new Response("oops", { status: 500 })],
  ])("says that it may have arrived when %s", async (_name, answered) => {
    const wrapper = await shown(question("q-unknown"));
    reply = answered;
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("may have arrived");
  });

  it("offers no answer while one is being sent from another page", async () => {
    const wrapper = await shown(question("q-sending", { status: "sending" }));
    expect(wrapper.get("[data-testid=asked-progress]").text()).toContain("Sending");
    expect(wrapper.find("[data-testid=asked-option]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=asked-put-away]").exists()).toBe(false);
  });

  it("puts the question away", async () => {
    const wrapper = await shown(question("q-away"));
    await wrapper.get("[data-testid=asked-put-away]").trigger("click");
    await flushPromises();
    expect(posts).toEqual([{ url: "/api/asked/s1/dismiss", body: { id: "q-away" } }]);
    expect(wrapper.get("[data-testid=asked-progress]").text()).toContain("Put away");
  });

  it("shows the figure as an image over its caption, and the caption alone when it cannot be drawn", async () => {
    const figure = { mermaid: "graph LR; A-->B", caption: "A leads to B" };
    expect((await shown(question("q-plain", { figure }))).find("[data-testid=asked-figure]").exists()).toBe(false);
    draw.mockResolvedValue({ src: "data:image/svg+xml,x", width: 30, height: 20 });
    const wrapper = await shown(question("q-figure", { figure }));
    expect(wrapper.get("[data-testid=asked-figure]").attributes()).toMatchObject({ src: "data:image/svg+xml,x", width: "30", height: "20" });
    expect(wrapper.text()).toContain("A leads to B");
  });
});

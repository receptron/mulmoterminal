// A question put with askUser, on the Overview (#4229).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ASK_LIMITS, type AskedQuestion } from "../../../../common/askUser";
import type { Overview } from "../../../../common/overview";

const draw = vi.hoisted(() => vi.fn());
vi.mock("../../../../src/components/overview/drawFigure", () => ({ drawFigure: draw }));

const { askedDrafts } = await import("../../../../src/composables/askedAnswer");
const { refreshOverview } = await import("../../../../src/composables/overviewStore");
const OverviewPane = (await import("../../../../src/components/overview/OverviewPane.vue")).default;

const question = (id: string, over: Partial<AskedQuestion> = {}): AskedQuestion => ({
  id,
  session: "s1",
  askedAtMs: 1,
  status: "open",
  attempts: 0,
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
let sentAs: unknown[];
const refused = (reason: string) => () => new Response(JSON.stringify({ reason }), { status: 409 });

beforeEach(() => {
  draw.mockReset().mockResolvedValue(null);
  posts = [];
  sentAs = [];
  reply = () => new Response("{}");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") return new Response(JSON.stringify(served));
      sentAs.push([init?.method, new Headers(init?.headers).get("content-type")]);
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      return reply();
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const deferred = <T>() => {
  const waiting: ((value: T) => void)[] = [];
  return { promise: new Promise<T>((done) => waiting.push(done)), resolve: (value: T) => waiting.forEach((give) => give(value)) };
};
const shown = async (asked: AskedQuestion) => {
  served = listing(asked);
  const wrapper = mount(OverviewPane);
  await flushPromises();
  return wrapper;
};

const pointerAt = async (element: Element, type: "pointerdown" | "pointerup" | "pointercancel" | "click", detail = 1) => {
  // Vue passes on no event of the millisecond in which its listener was added.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, detail });
  Object.defineProperty(event, "timeStamp", { value: performance.now() });
  element.dispatchEvent(event);
  await flushPromises();
};
const pressAt = (element: Element, detail: number) => pointerAt(element, "click", detail);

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

  // The whole card as the browser is given it, so that nothing on it can be another thing than it was.
  const outline = (element: Element): unknown[] => {
    const attributes = [...element.attributes].filter(({ name }) => !["class", "id", "for"].includes(name)).map(({ name, value }) => `${name}=${value}`);
    const inside = [...element.childNodes].flatMap((node): unknown[] => {
      if (node instanceof Element) return [outline(node)];
      const text = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "").trim() : "";
      return text === "" ? [] : [text];
    });
    // Of the classes only what carries meaning: line breaks kept, and which choice is the recommended one.
    const looks = ["whitespace-pre-wrap", "border-accent"].filter((name) => element.classList.contains(name));
    return [[element.tagName.toLowerCase(), ...attributes, ...looks].join(" "), ...inside];
  };
  const SIX = ["One", "Two", "Three", "Four", "Five", "Six"].map((label) => ({ label, consequence: `${label} it is` }));

  it.each([0, 1, 2, 3, 4, 5])("is the question whole, and sends the option pressed, with option %i recommended", async (recommended) => {
    const figure = { mermaid: "graph LR; A-->B", caption: "A leads to B" };
    draw.mockResolvedValue({ src: "data:image/svg+xml,x", width: 30, height: 20 });
    const optionOutline = ({ label, consequence }: (typeof SIX)[number], index: number) => [
      `button type=button data-testid=asked-option aria-disabled=false${index === recommended ? " border-accent" : ""}`,
      ["span", ["span", label], ...(index === recommended ? [["span", "Recommended"]] : [])],
      ["span whitespace-pre-wrap", consequence],
      ...(index === recommended ? [["span whitespace-pre-wrap", "Why: It is read last"]] : []),
    ];
    for (const pressed of SIX.keys()) {
      posts = [];
      const wrapper = await shown(question(`q-${recommended}-${pressed}`, { session: "s7", options: SIX, recommended, figure, attempts: 2 }));
      expect(outline(wrapper.get("[data-testid=overview-waiting]").element)).toEqual([
        "article data-testid=overview-waiting aria-label=me/app, Add a button",
        ["header", ["span", "me/app"], ["span", "Add a button"]],
        ["h3 data-testid=asked-decision", "Which side?"],
        ["p whitespace-pre-wrap", "The <b>button</b> is new."],
        ["figure", ["img src=data:image/svg+xml,x width=30 height=20 alt= data-testid=asked-figure"], ["figcaption whitespace-pre-wrap", "A leads to B"]],
        ...SIX.map(optionOutline),
        ["label", "Answer in your own words"],
        ["textarea rows=2 maxlength=8000 data-testid=asked-words"],
        ["button type=button data-testid=asked-send-words aria-disabled=true", "Answer with this"],
        [
          "div",
          ["button type=button data-testid=overview-open-terminal aria-label=Open the terminal, me/app, Add a button", "Open the terminal"],
          ["button type=button data-testid=asked-put-away aria-disabled=false", "Put this question away"],
        ],
        ["p", expect.stringMatching(/not in the grid yet.*pick the session from the resume list of an empty cell/)],
      ]);
      expect(wrapper.get("label").attributes("for")).toBe(wrapper.get("[data-testid=asked-words]").attributes("id"));
      await wrapper.findAll("[data-testid=asked-option]")[pressed]?.trigger("click");
      await flushPromises();
      expect(posts).toEqual([{ url: "/api/asked/s7/answer", body: { id: `q-${recommended}-${pressed}`, attempts: 2, option: pressed } }]);
      wrapper.unmount();
    }
  });

  it("sends the choice for that question, once, and leaves with it", async () => {
    const wrapper = await shown(question("q-once"));
    served = listing();
    const right = wrapper.findAll("[data-testid=asked-option]")[1];
    await Promise.all([right?.trigger("click"), right?.trigger("click")]);
    await flushPromises();
    expect(posts).toEqual([{ url: "/api/asked/s1/answer", body: { id: "q-once", attempts: 0, option: 1 } }]);
    expect(sentAs).toEqual([["POST", "application/json"]]);
    expect(wrapper.find("[data-testid=asked-decision]").exists()).toBe(false);
  });

  it("keeps the words that did not arrive, over leaving for the terminal and coming back", async () => {
    const wrapper = await shown(question("q-words"));
    await wrapper.get("[data-testid=asked-words]").setValue("The middle");
    reply = refused("undelivered");
    served = listing(question("q-words", { status: "undelivered", attempts: 1 }));
    await wrapper.get("[data-testid=asked-send-words]").trigger("click");
    await flushPromises();
    expect(posts[0]?.body).toEqual({ id: "q-words", attempts: 0, words: "The middle" });
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("was not typed in");
    wrapper.unmount();
    const again = await shown(question("q-words", { status: "undelivered", attempts: 1 }));
    expect(again.get<HTMLTextAreaElement>("[data-testid=asked-words]").element.value).toBe("The middle");
    expect(again.get("[data-testid=asked-problem]").text()).toContain("was not typed in");
    await again.get("[data-testid=asked-send-words]").trigger("click");
    await flushPromises();
    expect(posts[1]?.body).toEqual({ id: "q-words", attempts: 1, words: "The middle" });
  });

  it.each([
    ["no reply comes", () => Promise.reject(new Error("offline"))],
    ["the reply says nothing it knows", () => new Response("oops", { status: 500 })],
  ])("says that it may have arrived when %s, and sends no other until the user says so, though the list knows nothing of it", async (_name, answered) => {
    for (const status of ["open", "undelivered"] as const) {
      posts = [];
      const wrapper = await shown(question(`q-unknown-${status}`, { status }));
      const press = async (what: string) => {
        await wrapper.get(`[data-testid=${what}]`).trigger("click");
        await flushPromises();
      };
      await wrapper.get("[data-testid=asked-words]").setValue("The middle");
      reply = answered;
      await press("asked-option");
      expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("may have arrived");
      await press("asked-option");
      await press("asked-send-words");
      expect(posts).toHaveLength(1);
      await press("asked-again");
      await press("asked-send-words");
      expect(posts).toHaveLength(2);
      wrapper.unmount();
    }
  });

  it("takes the user's own words in a box with a name, no longer than the server takes", async () => {
    const wrapper = await shown(question("q-box"));
    const box = wrapper.get<HTMLTextAreaElement>("[data-testid=asked-words]").element;
    expect(wrapper.get("label").attributes("for")).toBe(box.id);
    expect([box.id !== "", box.maxLength, box.readOnly]).toEqual([true, ASK_LIMITS.words, false]);
  });

  it("offers no answer while one is being sent from another page", async () => {
    const wrapper = await shown(question("q-sending", { status: "sending" }));
    expect(wrapper.get<HTMLTextAreaElement>("[data-testid=asked-words]").element.readOnly).toBe(true);
    expect(wrapper.get("[data-testid=asked-progress]").text()).toContain("Sending");
    for (const control of ["asked-option", "asked-send-words", "asked-put-away"]) {
      const button = wrapper.get(`[data-testid=${control}]`);
      expect(button.attributes("aria-disabled")).toBe("true");
      await button.trigger("click");
    }
    expect(posts).toEqual([]);
  });

  it("believes the server once it has seen a later answer than this page's", async () => {
    const wrapper = await shown(question("q-later"));
    reply = refused("unsaved");
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("could not be saved");
    served = listing(question("q-later", { status: "unknown", attempts: 1 }));
    await refreshOverview();
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("may have arrived");
  });

  it("does not hold a refusal against an answer that another page gave while its own was on its way", async () => {
    const wrapper = await shown(question("q-meanwhile"));
    const answering = deferred<Response>();
    reply = () => answering.promise;
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    served = listing(question("q-meanwhile", { status: "undelivered", attempts: 1 }));
    await refreshOverview();
    answering.resolve(refused("unsaved")());
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("not typed in");
  });

  it.each([
    ["asked-option", "answer"],
    ["asked-put-away", "dismiss"],
  ])("sends nothing else while %s is on its way, a list from before included", async (control, act) => {
    const wrapper = await shown(question("q-one"));
    await wrapper.get("[data-testid=asked-words]").setValue("The middle");
    reply = () => new Promise<never>(() => undefined);
    await wrapper.get(`[data-testid=${control}]`).trigger("click");
    await refreshOverview();
    await flushPromises();
    for (const other of ["asked-option", "asked-send-words", "asked-put-away"]) await wrapper.get(`[data-testid=${other}]`).trigger("click");
    expect(posts.map(({ url }) => url)).toEqual([`/api/asked/s1/${act}`]);
  });

  it("does not hold an old refusal of its own against what the server says of a later answer", async () => {
    const wrapper = await shown(question("q-old"));
    reply = refused("unsaved");
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    served = listing(question("q-old", { status: "undelivered", attempts: 1 }));
    await refreshOverview();
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("not typed in");
  });

  it("keeps saying that an answer may have arrived when a later one could not be saved", async () => {
    const wrapper = await shown(question("q-both", { status: "unknown", attempts: 1 }));
    reply = refused("unsaved");
    await wrapper.get("[data-testid=asked-again]").trigger("click");
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("may have arrived");
  });

  it("keeps the draft of a question that is off the list for a while, and forgets the oldest of many", async () => {
    const wrapper = await shown(question("q-draft"));
    await wrapper.get("[data-testid=asked-words]").setValue("The middle");
    served = listing(question("q-next"));
    await refreshOverview();
    wrapper.unmount();
    const again = await shown(question("q-draft"));
    expect(again.get<HTMLTextAreaElement>("[data-testid=asked-words]").element.value).toBe("The middle");
    Array.from({ length: 20 }, (_, i) => askedDrafts.set(`q-later-${i}`, "x"));
    await again.get("[data-testid=asked-words]").setValue("The very middle");
    served = listing(question("q-next"));
    await refreshOverview();
    expect([askedDrafts.has("q-draft"), askedDrafts.has("q-later-0"), askedDrafts.size]).toEqual([true, false, 20]);
    await again.get("[data-testid=asked-words]").setValue("x");
    expect(askedDrafts.has("q-next")).toBe(true);
    await again.get("[data-testid=asked-words]").setValue("");
    expect(askedDrafts.has("q-next")).toBe(false);
    askedDrafts.clear();
  });
  it("keeps the draft of a question on the list, however many newer ones there are of others", async () => {
    await shown(question("q-listed-draft"));
    askedDrafts.set("q-listed-draft", "The middle");
    Array.from({ length: 21 }, (_, i) => askedDrafts.set(`q-other-${i}`, "x"));
    await refreshOverview();
    expect([askedDrafts.has("q-listed-draft"), askedDrafts.has("q-other-0"), askedDrafts.has("q-other-1")]).toEqual([true, false, true]);
    askedDrafts.clear();
  });
  it("counts what is written while the list is being read", async () => {
    await shown(question("q-listed"));
    Array.from({ length: 20 }, (_, i) => askedDrafts.set(`q-before-${i}`, "x"));
    const reading = refreshOverview();
    askedDrafts.set("q-meanwhile", "x");
    await reading;
    expect([askedDrafts.has("q-before-0"), askedDrafts.has("q-before-1"), askedDrafts.has("q-meanwhile")]).toEqual([false, true, true]);
    askedDrafts.clear();
  });
  it.each(["asked-option", "asked-send-words", "asked-put-away"])("drops the draft once the question is settled with %s, and not before", async (control) => {
    const wrapper = await shown(question("q-settled"));
    await wrapper.get("[data-testid=asked-words]").setValue("The middle");
    reply = refused("undelivered");
    await wrapper.get(`[data-testid=${control}]`).trigger("click");
    await flushPromises();
    expect(askedDrafts.has("q-settled")).toBe(true);
    reply = () => new Response("{}");
    await wrapper.get(`[data-testid=${control}]`).trigger("click");
    await flushPromises();
    expect(askedDrafts.has("q-settled")).toBe(false);
  });

  it("keeps the keyboard's place on a refusal, and gives it to the list when the card goes", async () => {
    served = listing(question("q-focus"));
    const wrapper = mount(OverviewPane, { attachTo: document.body });
    await flushPromises();
    const option = wrapper.get<HTMLButtonElement>("[data-testid=asked-option]");
    option.element.focus();
    reply = refused("undelivered");
    await option.trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(option.element);
    reply = () => new Response("{}");
    served = listing();
    await option.trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.get("h2").element);
    wrapper.unmount();
  });

  it("leaves the keyboard alone where it is not in the list", async () => {
    served = listing(question("q-elsewhere"));
    const wrapper = mount(OverviewPane, { attachTo: document.body });
    await flushPromises();
    expect(document.activeElement).toBe(document.body);
    served = listing();
    await refreshOverview();
    await flushPromises();
    expect(document.activeElement).toBe(document.body);
    wrapper.unmount();
  });

  it("puts the question away", async () => {
    const wrapper = await shown(question("q-away"));
    await wrapper.get("[data-testid=asked-put-away]").trigger("click");
    await flushPromises();
    expect(posts).toEqual([{ url: "/api/asked/s1/dismiss", body: { id: "q-away", attempts: 0 } }]);
    expect(wrapper.get("[data-testid=asked-progress]").text()).toContain("Put away");
  });

  it("says that it was answered, and takes nothing more, while a list from before still has it", async () => {
    const wrapper = await shown(question("q-listed"));
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-progress]").text()).toContain("Answered");
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await wrapper.get("[data-testid=asked-put-away]").trigger("click");
    expect(posts).toHaveLength(1);
  });

  it("no longer speaks of a failure to put it away once it is answered instead", async () => {
    const wrapper = await shown(question("q-instead"));
    expect(wrapper.find("[data-testid=asked-not-put-away]").exists()).toBe(false);
    reply = refused("unsaved");
    await wrapper.get("[data-testid=asked-put-away]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=asked-not-put-away]").exists()).toBe(true);
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=asked-not-put-away]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("could not be saved");
  });

  it("says that it could not be put away, and nothing of an answer that nobody gave", async () => {
    const wrapper = await shown(question("q-kept"));
    reply = refused("unknown");
    await wrapper.get("[data-testid=asked-put-away]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-not-put-away]").text()).toBe("This question could not be put away. Try again.");
    expect(wrapper.find("[data-testid=asked-problem]").exists()).toBe(false);
  });

  it("puts away one that may have been answered without speaking of an answer, and says both when it fails", async () => {
    const wrapper = await shown(question("q-doubt", { status: "unknown", attempts: 1 }));
    const answers: ((res: Response) => void)[] = [];
    reply = () => new Promise<Response>((resolve) => answers.push(resolve));
    await wrapper.get("[data-testid=asked-put-away]").trigger("click");
    expect(wrapper.get("[data-testid=asked-progress]").text()).toBe("Putting it away…");
    expect(posts).toEqual([{ url: "/api/asked/s1/dismiss", body: { id: "q-doubt", attempts: 1 } }]);
    answers.forEach((give) => give(refused("unsaved")()));
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-not-put-away]").text()).toContain("could not be put away");
    expect(wrapper.get("[data-testid=asked-problem]").text()).toContain("may have arrived");
  });

  it("sends no second answer after one that may have arrived until the user says so, each time", async () => {
    const wrapper = await shown(question("q-double"));
    const click = async (what: string) => {
      await wrapper.get(`[data-testid=${what}]`).trigger("click");
      await flushPromises();
    };
    await wrapper.get("[data-testid=asked-words]").setValue("The middle");
    for (const attempts of [0, 1]) {
      reply = refused("unknown");
      served = listing(question("q-double", { status: "unknown", attempts: attempts + 1 }));
      await click("asked-option");
      await click("asked-option");
      await click("asked-send-words");
      expect(posts).toHaveLength(attempts + 1);
      expect(wrapper.get("[data-testid=asked-option]").attributes("aria-disabled")).toBe("true");
      await click("asked-again");
      expect(wrapper.get("[data-testid=asked-option]").attributes("aria-disabled")).toBe("false");
    }
    await click("asked-send-words");
    expect(posts.at(-1)?.body).toEqual({ id: "q-double", attempts: 2, words: "The middle" });
  });

  it("asks for that again once another page has answered meanwhile, and after a try that brought no reply", async () => {
    const wrapper = await shown(question("q-again", { status: "unknown", attempts: 1 }));
    const isHeld = () => wrapper.get("[data-testid=asked-option]").attributes("aria-disabled") === "true";
    await wrapper.get("[data-testid=asked-again]").trigger("click");
    expect(isHeld()).toBe(false);
    served = listing(question("q-again", { status: "unknown", attempts: 2 }));
    await refreshOverview();
    await flushPromises();
    expect(isHeld()).toBe(true);
    await wrapper.get("[data-testid=asked-again]").trigger("click");
    reply = () => Promise.reject(new Error("offline"));
    await wrapper.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(isHeld()).toBe(true);
  });

  it("sends no words that hold nothing to read, which the server would refuse", async () => {
    const wrapper = await shown(question("q-blank"));
    const sent = vi.fn(() => new Response("{}"));
    reply = sent;
    for (const blank of [" \n ", " \u0007"]) {
      await wrapper.get("[data-testid=asked-words]").setValue(blank);
      expect(wrapper.get("[data-testid=asked-send-words]").attributes("aria-disabled")).toBe("true");
      await wrapper.get("[data-testid=asked-send-words]").trigger("click");
      await flushPromises();
    }
    expect(sent).not.toHaveBeenCalled();
    expect(wrapper.find("[data-testid=asked-problem]").exists()).toBe(false);
  });

  it("keeps two questions on the screen apart: the label, the words, what is under way, and where the answer goes", async () => {
    served = listing(
      question("q-one-of-two", { figure: { mermaid: "first", caption: "First" } }),
      question("q-two-of-two", { session: "s2", figure: { mermaid: "second", caption: "Second" } }),
    );
    draw.mockImplementation(async (source: string) => ({ src: `data:image/svg+xml,${source}`, width: 30, height: 20 }));
    const wrapper = mount(OverviewPane, { attachTo: document.body });
    await flushPromises();
    const [first, second] = wrapper.findAll("[data-testid=overview-waiting]");
    if (!first || !second) throw new Error("two cards");
    const labelled = [first, second].map((card) => card.get<HTMLLabelElement>("label").element.control);
    expect(labelled).toEqual([first, second].map((card) => card.get("[data-testid=asked-words]").element));
    expect(labelled[0]).not.toBe(labelled[1]);
    expect([first, second].map((card) => card.get("[data-testid=asked-figure]").attributes("src"))).toEqual([
      "data:image/svg+xml,first",
      "data:image/svg+xml,second",
    ]);
    await first.get("[data-testid=asked-words]").setValue("To the first");
    await second.get("[data-testid=asked-words]").setValue("To the second");
    reply = refused("unknown");
    await second.get("[data-testid=asked-send-words]").trigger("click");
    await flushPromises();
    expect([first, second].map((card) => card.find("[data-testid=asked-problem]").exists())).toEqual([false, true]);
    expect([first, second].map((card) => card.get("[data-testid=asked-option]").attributes("aria-disabled"))).toEqual(["false", "true"]);
    reply = () => new Promise<never>(() => undefined);
    await first.get("[data-testid=asked-send-words]").trigger("click");
    expect([first, second].map((card) => card.find("[data-testid=asked-progress]").exists())).toEqual([true, false]);
    expect(posts).toEqual([
      { url: "/api/asked/s2/answer", body: { id: "q-two-of-two", attempts: 0, words: "To the second" } },
      { url: "/api/asked/s1/answer", body: { id: "q-one-of-two", attempts: 0, words: "To the first" } },
    ]);
    askedDrafts.clear();
    wrapper.unmount();
  });

  it("takes the second press of a double-click for the card that has gone, not for the one now in its place", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const [one, two] = [question("q-goes"), question("q-moves-up", { session: "s2" })];
    served = listing(one, two);
    const wrapper = mount(OverviewPane);
    await flushPromises();
    const now = (what: string) => wrapper.get(`[data-testid=${what}]`).element;
    await pressAt(now("asked-put-away"), 1);
    expect(posts).toEqual([]);
    vi.advanceTimersByTime(500);
    served = listing(two);
    await pressAt(now("asked-put-away"), 1);
    expect(wrapper.findAll("[data-testid=asked-decision]")).toHaveLength(1);
    for (const what of ["asked-put-away", "asked-option"]) await pressAt(now(what), 2);
    vi.advanceTimersByTime(499);
    await pressAt(now("asked-option"), 1);
    expect(posts.map(({ url }) => url)).toEqual(["/api/asked/s1/dismiss"]);
    // A list that says the same again moves nothing.
    vi.advanceTimersByTime(1);
    await refreshOverview();
    await flushPromises();
    await pressAt(now("asked-option"), 1);
    expect(posts.map(({ url }) => url)).toEqual(["/api/asked/s1/dismiss", "/api/asked/s2/answer"]);
    vi.useRealTimers();
  });

  it.each<[string, () => unknown]>([
    ["another question took the place of the one it was meant for", () => (served = listing(question("q-next", { session: "s2" })))],
    ["a notice above pushed the cards down", () => vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"))],
  ])("answers nothing with a press begun just after %s, though let go later", async (_what, change) => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const wrapper = await shown(question("q-before"));
    const option = () => wrapper.get("[data-testid=asked-option]").element;
    vi.advanceTimersByTime(500);
    change();
    await refreshOverview();
    await flushPromises();
    vi.advanceTimersByTime(100);
    await pointerAt(option(), "pointerdown");
    vi.advanceTimersByTime(600);
    await pointerAt(option(), "pointerup");
    // As a browser that does not say which pointer clicked.
    option().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await flushPromises();
    expect(posts).toEqual([]);
    await pointerAt(option(), "pointerdown");
    await pointerAt(option(), "click");
    expect(posts).toHaveLength(1);
    wrapper.unmount();
    vi.useRealTimers();
  });

  it("does not hold a scroll by touch, begun as the list appeared, against a later press", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const wrapper = await shown(question("q-scrolled"));
    const option = wrapper.get("[data-testid=asked-option]").element;
    await pointerAt(option, "pointerdown");
    await pointerAt(option, "pointercancel");
    vi.advanceTimersByTime(500);
    await pressAt(option, 1);
    expect(posts).toHaveLength(1);
    wrapper.unmount();
    vi.useRealTimers();
  });

  it("takes nothing over from the question it replaces in the same session, whose answer and figure come late", async () => {
    const [drawing, answering] = [deferred<object>(), deferred<Response>()];
    const figureOf = (name: string) => ({ src: `data:image/svg+xml,${name}`, width: 30, height: 20 });
    draw.mockImplementation((source: string) => (source === "first" ? drawing.promise : Promise.resolve(figureOf("second"))));
    const wrapper = await shown(question("q-first", { figure: { mermaid: "first", caption: "First" } }));
    await wrapper.get("[data-testid=asked-words]").setValue("To the first");
    reply = () => answering.promise;
    await wrapper.get("[data-testid=asked-send-words]").trigger("click");
    served = listing(question("q-second", { decision: "Which colour?", figure: { mermaid: "second", caption: "Second" } }));
    await refreshOverview();
    await flushPromises();
    const words = 'To the second,\n\n  - in "lines"';
    await wrapper.get("[data-testid=asked-words]").setValue(words);
    drawing.resolve(figureOf("first"));
    answering.resolve(new Response("{}"));
    await flushPromises();
    expect(wrapper.get("[data-testid=asked-decision]").text()).toBe("Which colour?");
    expect(wrapper.get("[data-testid=asked-figure]").attributes("src")).toBe("data:image/svg+xml,second");
    expect(wrapper.get<HTMLTextAreaElement>("[data-testid=asked-words]").element.value).toBe(words);
    expect(wrapper.find("[data-testid=asked-problem]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=asked-progress]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=asked-option]").attributes("aria-disabled")).toBe("false");
    await wrapper.get("[data-testid=asked-send-words]").trigger("click");
    await flushPromises();
    expect(posts.map(({ body }) => body)).toEqual([
      { id: "q-first", attempts: 0, words: "To the first" },
      { id: "q-second", attempts: 0, words },
    ]);
    askedDrafts.clear();
  });

  it("shows the figure as an image over its caption, and the caption alone when it cannot be drawn", async () => {
    const figure = { mermaid: "graph LR; A-->B", caption: "A leads to B" };
    const plain = await shown(question("q-plain", { figure }));
    expect(plain.find("[data-testid=asked-figure]").exists()).toBe(false);
    expect(plain.text()).toContain("A leads to B");
    await plain.get("[data-testid=asked-option]").trigger("click");
    await flushPromises();
    expect(posts.map(({ body }) => body)).toEqual([{ id: "q-plain", attempts: 0, option: 0 }]);
    draw.mockResolvedValue({ src: "data:image/svg+xml,x", width: 30, height: 20 });
    const wrapper = await shown(question("q-figure", { figure }));
    expect(draw).toHaveBeenLastCalledWith("graph LR; A-->B");
    expect(wrapper.get("[data-testid=asked-figure]").attributes()).toMatchObject({ src: "data:image/svg+xml,x", width: "30", height: "20" });
    expect(wrapper.text()).toContain("A leads to B");
  });
});

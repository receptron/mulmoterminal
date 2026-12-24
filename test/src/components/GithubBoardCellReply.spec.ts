// A cell's reply area on the board (#3185): its screen, a line sent with Enter, and Claude's question
// dialog as buttons only when the question pane is switched on.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import type { AskQuestionEvent } from "../../../common/askQuestion";
import type { BoardCell } from "../../../common/githubBoard";
import QuestionPane from "../../../src/components/QuestionPane.vue";
import { setQuestionPaneEnabled } from "../../../src/composables/questionPane";
import { resetBoardReplies } from "../../../src/components/boardReplyState";

const GithubBoardCellReply = (await import("../../../src/components/GithubBoardCellReply.vue")).default;

const SESSION = "0b7d2c1e-1111-4222-8333-944455556666";
const cell = (over: Partial<BoardCell> = {}): BoardCell => ({ session: SESSION, cwd: "/w/a", working: false, waiting: false, ...over });

const question: AskQuestionEvent = {
  sessionId: SESSION,
  toolUseId: "tool-1",
  questions: [{ question: "Which way?", header: "Way", options: [{ label: "Left" }, { label: "Right" }], multiSelect: false }],
};

interface Call {
  url: string;
  init?: RequestInit | undefined;
}
let calls: Call[] = [];
let replyStatus = 200;
let releaseReply: (() => void) | null = null;
let holdQuestion = false;
let currentQuestion: AskQuestionEvent = question;
let answerStatus = 200;
let releaseQuestion: (() => void) | null = null;

beforeEach(() => {
  resetBoardReplies();
  calls = [];
  replyStatus = 200;
  releaseReply = null;
  holdQuestion = false;
  releaseQuestion = null;
  currentQuestion = question;
  answerStatus = 200;
  setQuestionPaneEnabled(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/screen")) return new Response(JSON.stringify({ screen: "Which way?\n> Left\n  Right" }));
      if (url.endsWith("/reply") && replyStatus === 0) {
        await new Promise<void>((resolve) => (releaseReply = resolve));
        return new Response(JSON.stringify({ ok: true }));
      }
      if (url.endsWith("/reply")) {
        return replyStatus === 200
          ? new Response(JSON.stringify({ ok: true }))
          : new Response(JSON.stringify({ error: "no live terminal" }), { status: replyStatus });
      }
      if (url === `/api/question/${SESSION}`) {
        if (holdQuestion) await new Promise<void>((resolve) => (releaseQuestion = resolve));
        return new Response(JSON.stringify({ question: currentQuestion }));
      }
      if (url.endsWith("/answer")) {
        return answerStatus === 200
          ? new Response(JSON.stringify({ ok: true }))
          : new Response(JSON.stringify({ ok: false, reason: "partial" }), { status: 409 });
      }
      return new Response("{}");
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setQuestionPaneEnabled(false);
});

const urls = (): string[] => calls.map((call) => call.url);

describe("GithubBoardCellReply", () => {
  it("reads the screen of a waiting cell by itself", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    expect(urls()).toContain(`/api/terminal/${SESSION}/screen`);
    expect(w.get('[data-testid="board-cell-screen"]').text()).toContain("Which way?");
  });

  it("reads nothing for a cell that is not waiting, until asked", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await flushPromises();
    expect(calls).toHaveLength(0);
    await w.get('[data-testid="board-cell-screen-load"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="board-cell-screen"]').exists()).toBe(true);
  });

  it("reads the screen when the cell starts waiting", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await flushPromises();
    await w.setProps({ cell: cell({ waiting: true }) });
    await flushPromises();
    expect(urls()).toContain(`/api/terminal/${SESSION}/screen`);
  });

  it("sends the typed line and clears the box", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    const input = w.get('[data-testid="board-cell-reply-input"]');
    await input.setValue("use the left one");
    await w.get("form").trigger("submit");
    await flushPromises();
    const reply = calls.find((call) => call.url === `/api/terminal/${SESSION}/reply`);
    expect(reply?.init?.method).toBe("POST");
    expect(JSON.parse(String(reply?.init?.body))).toEqual({ text: "use the left one" });
    expect((input.element as HTMLInputElement).value).toBe("");
  });

  it("sends nothing for a blank line", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await w.get('[data-testid="board-cell-reply-input"]').setValue("   ");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(calls).toHaveLength(0);
    expect(w.get('[data-testid="board-cell-reply-send"]').attributes("disabled")).toBeDefined();
  });

  it("keeps the text and says why when the terminal refused it", async () => {
    replyStatus = 409;
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    const input = w.get('[data-testid="board-cell-reply-input"]');
    await input.setValue("hello");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(w.get('[data-testid="board-cell-reply-error"]').text()).toBe("no live terminal");
    expect((input.element as HTMLInputElement).value).toBe("hello");
  });

  it.each([
    ["nothing came back", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["its answer was cut short", async () => new Response('{"err', { status: 409 })],
  ])("keeps the text and says to look first when %s", async (_what, respond) => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    vi.stubGlobal("fetch", vi.fn(respond));
    const input = w.get<HTMLInputElement>('[data-testid="board-cell-reply-input"]');
    await input.setValue("hello");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(w.get('[data-testid="board-cell-reply-error"]').text()).toContain("before you send it again");
    expect(input.element.value).toBe("hello");
  });

  it("does not ask for the question dialog while the question pane is off", async () => {
    mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    expect(urls()).not.toContain(`/api/question/${SESSION}`);
  });

  it("offers the question's options as buttons when the question pane is on, and answers by index", async () => {
    setQuestionPaneEnabled(true);
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    const pane = w.get('[data-testid="board-cell-reply"] section');
    expect(pane.text()).toContain("Which way?");
    expect(w.find('[data-testid="question-close-btn"]').exists()).toBe(false);
    const right = pane.findAll("button").find((button) => button.text().includes("Right"));
    await right?.trigger("click");
    await flushPromises();
    const answer = calls.find((call) => call.url === `/api/question/${SESSION}/answer`);
    expect(answer && JSON.parse(String(answer.init?.body))).toMatchObject({ toolUseId: "tool-1" });
  });
});

describe("one write at a time", () => {
  it("offers no reply box while a question dialog is up, even with text already typed", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    const input = w.get('[data-testid="board-cell-reply-input"]');
    await input.setValue("type over the dialog");
    setQuestionPaneEnabled(true);
    await w.setProps({ cell: cell({ waiting: true }) });
    await flushPromises();
    expect(input.attributes("disabled")).toBeDefined();
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(urls()).not.toContain(`/api/terminal/${SESSION}/reply`);
  });

  it("does not answer the question while a reply is still being typed", async () => {
    replyStatus = 0;
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await w.get('[data-testid="board-cell-reply-input"]').setValue("first");
    await w.get("form").trigger("submit");
    await flushPromises();
    setQuestionPaneEnabled(true);
    await w.setProps({ cell: cell({ waiting: true }) });
    await flushPromises();
    const right = w
      .get('[data-testid="board-cell-reply"] section')
      .findAll("button")
      .find((button) => button.text().includes("Right"));
    expect(w.get("fieldset").attributes("disabled")).toBeDefined();
    if (right?.element instanceof HTMLButtonElement) right.element.click();
    await flushPromises();
    expect(right?.attributes("aria-pressed")).toBe("false");
    expect(urls()).not.toContain(`/api/question/${SESSION}/answer`);
    releaseReply?.();
    await flushPromises();
    expect(w.get("fieldset").attributes("disabled")).toBeUndefined();
    await right?.trigger("click");
    await flushPromises();
    expect(urls()).toContain(`/api/question/${SESSION}/answer`);
  });
});

describe("while it is not yet known whether a question is open", () => {
  it("sends no reply until the question lookup has answered", async () => {
    holdQuestion = true;
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await w.get('[data-testid="board-cell-reply-input"]').setValue("too early");
    setQuestionPaneEnabled(true);
    await w.setProps({ cell: cell({ waiting: true }) });
    await flushPromises();
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(urls()).not.toContain(`/api/terminal/${SESSION}/reply`);
    releaseQuestion?.();
    await flushPromises();
    expect(w.find('[data-testid="board-cell-reply"] section').exists()).toBe(true);
  });

  it("asks for the question when the question pane is switched on while the panel is open", async () => {
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    expect(w.find('[data-testid="board-cell-reply"] section').exists()).toBe(false);
    setQuestionPaneEnabled(true);
    await flushPromises();
    expect(w.find('[data-testid="board-cell-reply"] section').exists()).toBe(true);
  });

  it("drops the buttons when the pane is switched off, but keeps the reply shut until the cell stops waiting", async () => {
    setQuestionPaneEnabled(true);
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    expect(w.find('[data-testid="board-cell-reply"] section').exists()).toBe(true);
    setQuestionPaneEnabled(false);
    await flushPromises();
    const input = w.get('[data-testid="board-cell-reply-input"]');
    expect(w.find('[data-testid="board-cell-reply"] section').exists()).toBe(false);
    expect(input.attributes("disabled")).toBeDefined();
    await w.setProps({ cell: cell({ waiting: false }) });
    await flushPromises();
    expect(input.attributes("disabled")).toBeUndefined();
  });

  it("keeps the reply shut when the question lookup fails, rather than reading that as no question", async () => {
    setQuestionPaneEnabled(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url === `/api/question/${SESSION}`) return new Response("oops", { status: 500 });
        return new Response(JSON.stringify({ screen: "" }));
      }),
    );
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await w.get('[data-testid="board-cell-reply-input"]').setValue("into the dialog?");
    await w.setProps({ cell: cell({ waiting: true }) });
    await flushPromises();
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(urls()).not.toContain(`/api/terminal/${SESSION}/reply`);
  });

  it("lets a slow lookup from before the switch went off put nothing back", async () => {
    holdQuestion = true;
    setQuestionPaneEnabled(true);
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    setQuestionPaneEnabled(false);
    await flushPromises();
    releaseQuestion?.();
    await flushPromises();
    expect(w.find('[data-testid="board-cell-reply"] section').exists()).toBe(false);
  });
});

describe("a failed answer", () => {
  it("is shown over its own question, and not over the next one", async () => {
    setQuestionPaneEnabled(true);
    answerStatus = 409;
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    const pane = () => w.get('[data-testid="board-cell-reply"] section');
    await pane()
      .findAll("button")
      .find((button) => button.text().includes("Right"))
      ?.trigger("click");
    await flushPromises();
    expect(pane().text()).toContain("or part of it");
    currentQuestion = { ...question, toolUseId: "tool-2" };
    await w.get('[data-testid="board-cell-screen-load"]').trigger("click");
    await flushPromises();
    expect(pane().text()).not.toContain("or part of it");
    expect(
      pane()
        .findAll("button")
        .some((button) => button.text().includes("Right")),
    ).toBe(true);
  });
});

describe("an answer that comes back after the next question was read", () => {
  it.each([
    ["picks", [[0]], 409],
    ["words", "neither", 200],
  ])("leaves that question up: %s", async (_how, answered, status) => {
    setQuestionPaneEnabled(true);
    answerStatus = status;
    const w = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
    await flushPromises();
    const others = vi.mocked(fetch).getMockImplementation();
    let release = (): void => undefined;
    vi.mocked(fetch).mockImplementation(async (...call) => {
      if (String(call[0]).endsWith("/answer")) await new Promise<void>((resolve) => (release = resolve));
      return others ? others(...call) : new Response("{}");
    });
    w.getComponent(QuestionPane).vm.$emit(typeof answered === "string" ? "say" : "answer", answered);
    await flushPromises();
    currentQuestion = { ...question, toolUseId: "tool-2" };
    await w.get('[data-testid="board-cell-screen-load"]').trigger("click");
    await flushPromises();
    const pane = w.getComponent(QuestionPane);
    const option = pane.get<HTMLButtonElement>('[data-testid="question-option"]');
    const draft = pane.get('[data-testid="question-other"]');
    const answersSent = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/answer")).length;
    expect(pane.get("fieldset").attributes("disabled")).toBeDefined();
    await draft.setValue("mine");
    option.element.click();
    pane.get<HTMLButtonElement>('[data-testid="question-other-btn"]').element.click();
    await flushPromises();
    expect(answersSent()).toBe(1);
    expect(option.attributes("aria-pressed")).toBe("false");
    release();
    await flushPromises();
    expect(pane.props()).toMatchObject({ event: { toolUseId: "tool-2" }, failure: null, busy: false });
    expect(pane.get("fieldset").attributes("disabled")).toBeUndefined();
    expect(pane.get<HTMLTextAreaElement>('[data-testid="question-other"]').element.value).toBe("mine");
    await option.trigger("click");
    await flushPromises();
    release();
    await flushPromises();
    expect(answersSent()).toBe(2);
  });
});

describe("a line typed while a reply is in flight", () => {
  it("survives the reply's success; only the line that was sent is cleared", async () => {
    replyStatus = 0;
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    const input = w.get('[data-testid="board-cell-reply-input"]');
    await input.setValue("first");
    await w.get("form").trigger("submit");
    await flushPromises();
    await input.setValue("second, typed meanwhile");
    releaseReply?.();
    await flushPromises();
    expect((input.element as HTMLInputElement).value).toBe("second, typed meanwhile");
    const reply = calls.find((call) => call.url === `/api/terminal/${SESSION}/reply`);
    expect(JSON.parse(String(reply?.init?.body))).toEqual({ text: "first" });
  });
});

describe("after the panel closes", () => {
  it("schedules nothing more when a reply finishes after unmount", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    replyStatus = 0;
    const w = mount(GithubBoardCellReply, { props: { cell: cell() } });
    await w.get('[data-testid="board-cell-reply-input"]').setValue("late");
    await w.get("form").trigger("submit");
    await flushPromises();
    w.unmount();
    releaseReply?.();
    await flushPromises();
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(before);
    vi.useRealTimers();
  });
});

// Another screen in front takes the board away, and coming back makes a new one (#4320).
describe("on a board that was left and opened again", () => {
  const openBoard = (session = SESSION) => mount(GithubBoardCellReply, { props: { cell: cell({ session }) } });
  type Board = ReturnType<typeof openBoard>;
  const box = (board: Board) => board.get<HTMLInputElement>('[data-testid="board-cell-reply-input"]');
  const sendAndLeave = async (typed: string): Promise<void> => {
    const board = openBoard();
    await box(board).setValue(typed);
    await board.get("form").trigger("submit");
    await flushPromises();
    board.unmount();
  };

  it("a reply not sent yet is still there, for its own session only", async () => {
    const board = openBoard();
    await box(board).setValue("half written");
    board.unmount();
    expect(box(openBoard()).element.value).toBe("half written");
    expect(box(openBoard("another-session")).element.value).toBe("");
  });

  it("one still being sent cannot be sent again, and is gone once it has arrived", async () => {
    replyStatus = 0;
    await sendAndLeave("on its way");
    const board = openBoard();
    expect(box(board).element.value).toBe("on its way");
    expect(board.get("[data-testid=board-cell-reply-send]").attributes("disabled")).toBeDefined();
    releaseReply?.();
    await flushPromises();
    expect(box(board).element.value).toBe("");
  });

  it("what was typed after the one being sent stays", async () => {
    replyStatus = 0;
    await sendAndLeave("first");
    const board = openBoard();
    await box(board).setValue("second");
    releaseReply?.();
    await flushPromises();
    expect(box(board).element.value).toBe("second");
  });

  it("one that did not arrive says so", async () => {
    replyStatus = 409;
    await sendAndLeave("refused");
    const board = openBoard();
    expect(box(board).element.value).toBe("refused");
    expect(board.get("[data-testid=board-cell-reply-error]").text()).toBe("no live terminal");
  });

  it("an answer in own words is still there for its question, and not for the next one", async () => {
    setQuestionPaneEnabled(true);
    const openAsking = async () => {
      const board = mount(GithubBoardCellReply, { props: { cell: cell({ waiting: true }) } });
      await flushPromises();
      return board.get<HTMLTextAreaElement>("[data-testid=question-other]");
    };
    await (await openAsking()).setValue("neither");
    expect((await openAsking()).element.value).toBe("neither");
    currentQuestion = { ...question, toolUseId: "tool-2" };
    expect((await openAsking()).element.value).toBe("");
  });
});

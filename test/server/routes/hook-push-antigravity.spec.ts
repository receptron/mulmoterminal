// @vitest-environment node
// What a Antigravity cell's finished-turn push says, pinned at the route agy's Stop hook posts to.
//
// The reader (antigravityCurrentTurnReply) has its own spec; this pins that the push actually reaches
// it — through the antigravity branch of latestReply, with the session key — and that an unanswered
// turn says nothing rather than an older reply (#1650).
import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountHookRoute } from "../../../server/routes/hook-routes";
import {
  aiTitles,
  antigravityConfirmedConversations,
  claimedAntigravityConversations,
  lastPrompts,
  lastResponses,
  ptys,
} from "../../../server/session/registry";

const pushes: Array<{ title: string; body: string }> = [];
// A hook naming its conversation maps the session to it, and the mapping is appended to the real
// ~/.mulmoterminal log. Stubbed so a test never records a session that never existed there.
// The stub keeps the mapping, and the reply reader below answers only through it: the push reads the
// reply in the same request that binds the conversation, so a binding moved after the read shows.
const known = vi.hoisted(() => new Map<string, { conversationId: string; cwd: string }>());
vi.mock("../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/registry.js")>()),
  antigravityConversations: known,
  isUserScheduledSession: () => false,
  rememberAntigravityConversation: vi.fn((sessionId: string, conversationId: string, cwd: string) => {
    known.set(sessionId, { conversationId, cwd });
  }),
}));

vi.mock("../../../server/infra/http/web-push.js", () => ({
  sendWebPush: async (title: string, body: string) => {
    pushes.push({ title, body });
    return null;
  },
}));

vi.mock("../../../server/config/config-routes.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/config/config-routes")>()),
  getPushEnabled: () => true,
  getPushKinds: () => ["finished", "waiting"],
}));

const ID = "4078f9a6-4ce0-4906-a544-ca0cf917eb96";
const CWD = "/work/project";

const CONVERSATION = "11723809-6245-4649-a089-d243228ab19b";
// Keyed by the session key, so a read under any other key answers null and the test sees it; and only
// for the conversation the session is mapped to when the read happens.
const events = vi.hoisted(() => ({ reply: null as string | null }));
vi.mock("../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/session-reads")>()),
  antigravityCurrentTurnReply: async (sessionKey: string) =>
    sessionKey === "4078f9a6-4ce0-4906-a544-ca0cf917eb96" && known.get(sessionKey)?.conversationId === "11723809-6245-4649-a089-d243228ab19b"
      ? events.reply
      : null,
  latestUserPrompt: async () => null,
}));

const deps = {
  setWorking: vi.fn(),
  setWaiting: vi.fn(),
  raiseDialog: vi.fn(),
  setBackground: vi.fn(),
  publishActivity: vi.fn(),
  forgetTitle: vi.fn(),
  noteTitleTurn: vi.fn(),
  noteWorkPhase: vi.fn(),
  maybeGenerateTitle: vi.fn(async () => {}),
  recordToolCallStart: vi.fn(async () => {}),
  recordToolCallEnd: vi.fn(async () => {}),
  publishDirConfig: vi.fn(),
  publishFileWrite: vi.fn(),
  publishPromptSubmitted: vi.fn(),
  publishQuestion: vi.fn(),
  uiPort: "34567",
};

const app = express();
app.use(express.json());
mountHookRoute(app, deps);
const call = routeCall(app);

const postStop = async () => {
  const res = await call(
    "/api/hook",
    jsonPost(
      { conversationId: CONVERSATION, workspacePaths: [CWD], terminationReason: "NO_TOOL_CALL", fullyIdle: true },
      { "x-mt-agent": "antigravity", "x-mt-hook": "Stop", "x-mt-session": ID },
    ),
  );
  expect(res.status).toBe(200);
};

const nextPush = async (): Promise<{ title: string; body: string }> => {
  await vi.waitFor(() => expect(pushes).toHaveLength(1));
  const sent = pushes[0];
  if (!sent) throw new Error("no push was sent");
  return sent;
};

beforeEach(() => {
  pushes.length = 0;
  known.clear();
  antigravityConfirmedConversations.clear();
  claimedAntigravityConversations.clear();
  events.reply = null;
  lastPrompts.set(ID, "read a.txt");
  aiTitles.delete(ID);
  lastResponses.delete(ID);
  ptys.set(ID, { term: { kill: () => undefined }, ws: null, buffer: "", cwd: CWD, active: false, agent: "antigravity" } as never);
});

describe("a Antigravity cell's finished turn", () => {
  // The cell's first Stop is also the moment its conversation becomes known.
  it("says what this turn answered, read from agy's transcript", async () => {
    events.reply = "The fruits are apple and banana.";
    await postStop();

    expect((await nextPush()).body).toBe("The fruits are apple and banana.");
    expect(lastResponses.get(ID)).toBe("The fruits are apple and banana.");
  });

  it("says nothing about the outcome when this turn has no answer, instead of an older one", async () => {
    await postStop();

    const { body } = await nextPush();
    expect(body).toBe("タスクが完了しました");
    expect(lastResponses.has(ID)).toBe(false);
  });
});

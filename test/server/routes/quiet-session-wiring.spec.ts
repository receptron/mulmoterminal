// @vitest-environment node
// The wiring of spawnBackgroundChat notify:false (#4046): the real spawn route marks the session, the
// real hook route reaches the real push gate, and the real lifecycle publishes the mark on the row.
// The rule itself has its own spec (test/common/quietNotify.spec.ts); this proves it is CONNECTED.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { SESSION_HEADER } from "../../../server/backends/files/presentPathRoot.js";

// node:fs is mocked so the registry's logs never reach the real home (worker-failure-wiring.spec's pattern).
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const promises = {
    readFile: vi.fn(async () => ""),
    appendFile: vi.fn(async () => undefined),
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
  };
  const realpathSync = Object.assign(
    vi.fn((p: string) => p),
    { native: vi.fn((p: string) => p) },
  );
  return { ...actual, promises, realpathSync, default: { ...actual, promises, realpathSync } };
});

const pushes: string[] = [];
vi.mock("../../../server/infra/http/web-push.js", () => ({
  sendWebPush: async (title: string) => {
    pushes.push(title);
    return null;
  },
}));
vi.mock("../../../server/config/config-routes.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/config/config-routes")>()),
  getPushEnabled: () => true,
  getPushKinds: () => ["finished", "waiting"],
}));
vi.mock("../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/session-reads")>()),
  claudeCurrentTurnReply: async () => null,
  latestUserPrompt: async () => null,
}));

const noteUserSession = vi.fn();
vi.mock("../../../server/session/user-sessions.js", () => ({ noteUserSession }));

const { mountPluginRoutes } = await import("../../../server/routes/plugin-routes.js");
const { mountHookRoute } = await import("../../../server/routes/hook-routes.js");
const { createSessionLifecycle } = await import("../../../server/session/lifecycle.js");
const { activity, lastResponses } = await import("../../../server/session/registry.js");
const fs = await import("node:fs");

const noSpawn = (() => ({})) as never;
const app = express();
app.use(express.json());
mountPluginRoutes(app, {
  spawnClaudePty: noSpawn,
  spawnCodexPty: noSpawn,
  spawnAntigravityPty: noSpawn,
  spawnGrokPty: noSpawn,
  spawnMusePty: noSpawn,
  spawnCopilotPty: noSpawn,
  spawnCursorPty: noSpawn,
  registerBackgroundSession: () => {},
});
mountHookRoute(app, {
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
});
const call = routeCall(app);

async function spawn(body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<string> {
  const res = await call("/api/plugin/spawnBackgroundChat", jsonPost({ message: "do the thing", hidden: false, ...body }, headers));
  return String((res.body as { jsonData?: { chatId?: string } }).jsonData?.chatId);
}

async function hook(id: string, body: Record<string, unknown>): Promise<void> {
  const res = await call("/api/hook", jsonPost(body, { "x-mt-session": id }));
  expect(res.status).toBe(200);
}

// The push is fire-and-forget, so give it the time it would take to be sent before counting none.
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const STOP = { hook_event_name: "Stop", last_assistant_message: "done" };
const ASK = { hook_event_name: "Notification", message: "Claude needs your permission", notification_type: "permission_prompt" };

beforeEach(() => {
  pushes.length = 0;
});

describe("the phone push for a notify:false session", () => {
  it("is not sent for a finished turn, while the roster still gets the reply", async () => {
    const id = await spawn({ notify: false });
    await hook(id, STOP);
    await vi.waitFor(() => expect(lastResponses.get(id)).toBe("done"));
    await settle();
    expect(pushes).toEqual([]);
  });

  it("is still sent when the session is blocked on input", async () => {
    const id = await spawn({ notify: false });
    await hook(id, ASK);
    await vi.waitFor(() => expect(pushes).toHaveLength(1));
  });

  it("is sent as before for a session that did not ask for quiet", async () => {
    const id = await spawn({});
    await hook(id, STOP);
    await vi.waitFor(() => expect(pushes).toHaveLength(1));
  });
});

describe("the user's own sessions (#4308)", () => {
  const CALLER = "0b7d2c1e-1111-4222-8333-944455556666";

  it("include a chat the app opened, and neither one an agent opened nor one nobody sees", async () => {
    noteUserSession.mockClear();
    const own = await spawn({});
    await spawn({}, { [SESSION_HEADER]: CALLER });
    await spawn({ hidden: true });
    expect(noteUserSession.mock.calls).toEqual([[own]]);
  });
});

describe("the session row a notify:false session publishes", () => {
  const rowOf = (id: string): unknown => {
    const publish = vi.fn();
    const lifecycle = createSessionLifecycle({
      publish,
      forgetTitle: vi.fn(),
      sessionActivityPublisher: { publish: vi.fn(), forget: vi.fn() },
      workPhaseOf: vi.fn(() => null),
      forgetWorkPhase: vi.fn(),
      forgetTerminalSize: vi.fn(),
      forgetPaneMode: vi.fn(),
    } as never);
    activity.set(id, { working: false, waiting: true, event: "Stop" });
    lifecycle.publishActivity(id);
    return publish.mock.calls.at(-1)?.[1];
  };

  it("carries the mark", async () => {
    expect(rowOf(await spawn({ notify: false }))).toMatchObject({ quiet: true });
  });

  it("does not, for an ordinary session", async () => {
    expect(rowOf(await spawn({}))).toMatchObject({ quiet: false });
  });
});

// Read back after a restart: the mark is only durable if it reaches the log.
describe("the notify:false mark on disk", () => {
  it("appends the session to quiet-sessions.json, and an ordinary one not at all", async () => {
    const quietAppends = () =>
      vi
        .mocked(fs.promises.appendFile)
        .mock.calls.filter(([file]) => String(file).endsWith("quiet-sessions.json"))
        .map(([, data]) => String(data));
    const quietId = await spawn({ notify: false });
    const loudId = await spawn({});
    await vi.waitFor(() => expect(quietAppends().join("")).toContain(quietId));
    expect(quietAppends().join("")).not.toContain(loudId);
  });
});

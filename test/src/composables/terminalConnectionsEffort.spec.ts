// The heat and agents frames reach the slot's view through the socket (#4387), and a new socket starts both over.
import { it, expect, vi, afterEach } from "vitest";

const { termState, keyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());
vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(termState, keyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

import * as conn from "../../../src/composables/useTerminalConnections";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const KEY = "cell-effort";
const RECONNECTED_MS = 10_000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  conn.release(KEY);
});

it("hands the heat and the active agents to the view, and starts both over on a reconnect", () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeWebSocket);
  conn.attach(KEY, { sessionId: "s", cwd: "/w", devTerminal: false, command: null, launcher: null }, {}, document.createElement("div"));
  const ws = FakeWebSocket.instances.at(-1);
  ws?.onopen?.();
  ws?.onmessage?.({ data: JSON.stringify({ type: "heat", level: 3, finale: false }) });
  ws?.onmessage?.({ data: JSON.stringify({ type: "agents", count: 30 }) });
  expect(conn.connView.get(KEY)).toMatchObject({ heatLevel: 3, activeAgents: 30, status: "connected" });
  ws?.onclose?.();
  expect(conn.connView.get(KEY)).toMatchObject({ status: "disconnected", heatLevel: 0, activeAgents: 0 });
  vi.advanceTimersByTime(RECONNECTED_MS);
  expect(FakeWebSocket.instances.at(-1)).not.toBe(ws);
  expect(conn.connView.get(KEY)).toMatchObject({ heatLevel: 0, activeAgents: 0 });
});

it("forgets both when another page takes the session over, which never measures here again", () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeWebSocket);
  conn.attach(KEY, { sessionId: "s", cwd: "/w", devTerminal: false, command: null, launcher: null }, {}, document.createElement("div"));
  const ws = FakeWebSocket.instances.at(-1);
  ws?.onopen?.();
  ws?.onmessage?.({ data: JSON.stringify({ type: "heat", level: 4, finale: false }) });
  ws?.onmessage?.({ data: JSON.stringify({ type: "agents", count: 7 }) });
  ws?.onmessage?.({ data: JSON.stringify({ type: "superseded" }) });
  ws?.onclose?.();
  vi.advanceTimersByTime(RECONNECTED_MS);
  expect(FakeWebSocket.instances.at(-1)).toBe(ws);
  expect(conn.connView.get(KEY)).toMatchObject({ isElsewhere: true, heatLevel: 0, activeAgents: 0 });
});

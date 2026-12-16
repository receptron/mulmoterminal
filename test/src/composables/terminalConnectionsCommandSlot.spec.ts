// A command cell's slot (#4108): filed under the cell's id, it outlives the cell's component, so a
// page turn that unmounts the cell neither closes the command's socket nor opens a second one. The
// command's end is kept on the slot for the cell that mounts on it next, and a slot running a
// different command (or none) is reconnected rather than shown under this one.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());

vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

import * as conn from "../../../src/composables/useTerminalConnections";
import type { RunCommand } from "../../../src/components/runCommand";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const KEY = "cell-command";
const BUILD: RunCommand = { source: "script", index: 0, label: "build", cwd: "/w" };
const TEST: RunCommand = { source: "script", index: 1, label: "test", cwd: "/w" };
const commandTarget = (command: RunCommand): conn.ConnTarget => ({ sessionId: null, cwd: "/w", devTerminal: false, command, launcher: null });
const shellTarget: conn.ConnTarget = { sessionId: null, cwd: "/w", devTerminal: false, command: null, launcher: { shell: true } };
const exitFrame = { data: JSON.stringify({ type: "exit", exitCode: 0 }) };
const errorFrame = { data: JSON.stringify({ type: "error", message: "failed to start" }) };
const exited = () => conn.connView.get(KEY)?.commandExited;
const sockets = () => FakeWebSocket.instances.length;
const lastSocket = (): FakeWebSocket => {
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error("no socket created");
  return ws;
};

let host: HTMLElement;
const mountOn = (target: conn.ConnTarget): FakeWebSocket => {
  host = document.createElement("div");
  conn.attach(KEY, target, {}, host);
  return lastSocket();
};

describe("a command cell's slot", () => {
  beforeEach(() => {
    FakeWebSocket.instances.length = 0;
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });
  afterEach(() => {
    conn.release(KEY);
    vi.unstubAllGlobals();
  });

  it("keeps the command's socket open across a detach and reuses it on the next attach", () => {
    const ws = mountOn(commandTarget(BUILD));
    conn.detach(KEY, host);
    expect(ws.readyState).toBe(FakeWebSocket.OPEN);
    conn.attach(KEY, commandTarget(BUILD), {}, document.createElement("div"));
    expect(sockets()).toBe(1);
    expect(ws.readyState).toBe(FakeWebSocket.OPEN);
  });

  it("starts with the command not ended", () => {
    mountOn(commandTarget(BUILD));
    expect(exited()).toBe(false);
  });

  it("marks the command ended on its exit, and on a failed start", () => {
    mountOn(commandTarget(BUILD)).onmessage?.(exitFrame);
    expect(exited()).toBe(true);
    conn.release(KEY);
    mountOn(commandTarget(BUILD)).onmessage?.(errorFrame);
    expect(exited()).toBe(true);
  });

  it("keeps the end through a detach, for the cell that mounts on the slot next", () => {
    mountOn(commandTarget(BUILD));
    conn.detach(KEY, host);
    lastSocket().onmessage?.(exitFrame);
    conn.attach(KEY, commandTarget(BUILD), {}, document.createElement("div"));
    expect(exited()).toBe(true);
    expect(sockets()).toBe(1);
  });

  it("clears the end when the command is run again", () => {
    mountOn(commandTarget(BUILD)).onmessage?.(exitFrame);
    conn.retarget(KEY, commandTarget(BUILD));
    expect(sockets()).toBe(2);
    expect(exited()).toBe(false);
  });

  it("does not mark a session slot's exit as a command's", () => {
    mountOn(shellTarget).onmessage?.(exitFrame);
    expect(exited()).toBe(false);
  });

  it("reconnects a live slot that runs another command instead of showing it under this one", () => {
    const first = mountOn(commandTarget(BUILD));
    conn.detach(KEY, host);
    conn.attach(KEY, commandTarget(TEST), {}, document.createElement("div"));
    expect(sockets()).toBe(2);
    expect(first.readyState).toBe(FakeWebSocket.CLOSED);
    expect(lastSocket().url).toContain("index=1");
  });

  it("reconnects a live slot that runs a session when a command is asked for", () => {
    mountOn(shellTarget);
    conn.detach(KEY, host);
    conn.attach(KEY, commandTarget(BUILD), {}, document.createElement("div"));
    expect(sockets()).toBe(2);
  });
});

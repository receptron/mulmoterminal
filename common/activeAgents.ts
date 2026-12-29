// The `agents` frame: how many agents of a session sent a prompt or tool hook lately (#4387).
import { isRecord } from "./isRecord.js";

export interface AgentsFrame {
  type: "agents";
  count: number;
}

export const agentsFrameOf = (msg: unknown): { count: number } | null =>
  isRecord(msg) && msg.type === "agents" && typeof msg.count === "number" && Number.isInteger(msg.count) && msg.count >= 0 ? { count: msg.count } : null;

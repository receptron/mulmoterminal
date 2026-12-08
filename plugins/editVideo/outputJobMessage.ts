import type { OutputJobStatus } from "./outputJobStatus.js";

/** The message key, under the job's own section of the card's messages, that says how an output job stands; null when nothing needs saying. */
export function outputJobMessage<Done extends object>(status: OutputJobStatus<Done> | null): { key: string; params?: Record<string, string> } | null {
  switch (status?.state) {
    case "working":
    case "cancelled":
      return { key: status.state };
    case "unavailable":
      return { key: "unavailable", params: { commands: status.missing.join(", ") } };
    case "failed":
      return { key: "failed", params: { error: status.error } };
    case "blocked":
      return { key: `blocked.${status.reason}` };
    default:
      return null;
  }
}

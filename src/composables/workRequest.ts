// What the user wants done, written on the Overview (#4361). Kept apart from the box, which goes with the page.
import { reactive } from "vue";
import { readRequestText } from "../../common/workRequest";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";

/** `unsure` when no answer came back: the session may have been started. */
export type RequestOutcome = "sent" | "refused" | "unsure";

export const workRequest = reactive<{ text: string; isSending: boolean; outcome: RequestOutcome | null }>({ text: "", isSending: false, outcome: null });

async function post(text: string): Promise<RequestOutcome> {
  try {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) };
    const res = await fetchWithTimeout("/api/work-request", init, SLOW_COMMAND_TIMEOUT_MS);
    return res.ok ? "sent" : "refused";
  } catch {
    return "unsure";
  }
}

export async function sendWorkRequest(): Promise<void> {
  const text = readRequestText(workRequest.text);
  if (text === null || workRequest.isSending) return;
  Object.assign(workRequest, { isSending: true, outcome: null });
  const outcome = await post(text);
  Object.assign(workRequest, { isSending: false, outcome, ...(outcome === "sent" && { text: "" }) });
}

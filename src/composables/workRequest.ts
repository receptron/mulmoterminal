// What the user wants done, written on the Overview (#4361). Kept apart from the box, which goes with the page.
import { reactive } from "vue";
import { readRequestAnswer, readRequestText, type RequestAnswer } from "../../common/workRequest";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";

/** `unsure` when no answer of this server's came back: the session may have been started. */
export type RequestOutcome = RequestAnswer | "unsure";

const CLIENT_ERROR = 400;
const SERVER_ERROR = 500;

export const workRequest = reactive<{ text: string; isSending: boolean; outcome: RequestOutcome | null }>({ text: "", isSending: false, outcome: null });

async function post(text: string): Promise<RequestOutcome> {
  try {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) };
    const res = await fetchWithTimeout("/api/work-request", init, SLOW_COMMAND_TIMEOUT_MS);
    const isTurnedDown = res.status >= CLIENT_ERROR && res.status < SERVER_ERROR;
    return isTurnedDown ? "refused" : (readRequestAnswer(await res.json()) ?? "unsure");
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

/** That one arrived says nothing of the text that is written next. */
export function forgetSent(): void {
  if (workRequest.outcome === "sent") workRequest.outcome = null;
}

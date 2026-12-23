// Answering a question put with the askUser tool (#4229).
import { reactive } from "vue";
import { isAskFailure, type AskAnswer, type AskedQuestion, type AskFailure } from "../../common/askUser";
import { isRecord } from "../../common/isRecord";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** What the user has written for each question and not sent. Outside the card, which goes when they look at the terminal. */
export const askedDrafts = reactive(new Map<string, string>());

type Asked = Pick<AskedQuestion, "session" | "id">;

// No reply says nothing of whether it was typed.
async function post({ session, id }: Asked, act: "answer" | "dismiss", answer: AskAnswer | Record<string, never>): Promise<AskFailure | null> {
  try {
    const res = await fetchWithTimeout(`/api/asked/${encodeURIComponent(session)}/${act}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, ...answer }),
    });
    if (res.ok) return null;
    const body: unknown = await jsonBody(res);
    return isRecord(body) && isAskFailure(body.reason) ? body.reason : "unknown";
  } catch {
    return "unknown";
  }
}

/** Null when the answer was typed in. */
export const answerAsked = (asked: Asked, answer: AskAnswer): Promise<AskFailure | null> => post(asked, "answer", answer);
export const putAwayAsked = (asked: Asked): Promise<AskFailure | null> => post(asked, "dismiss", {});

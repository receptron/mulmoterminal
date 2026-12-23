// Answering a question put with the askUser tool (#4229).
import { reactive } from "vue";
import { isAskFailure, type AskAnswer, type AskedQuestion, type AskFailure } from "../../common/askUser";
import { isRecord } from "../../common/isRecord";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** What the user has written for each question and not sent. Outside the card, which goes when they look at the terminal. */
export const askedDrafts = reactive(new Map<string, string>());

/** The last one written becomes the newest. */
export function keepDraft(id: string, text: string): void {
  askedDrafts.delete(id);
  if (text !== "") askedDrafts.set(id, text);
}

const MAX_UNLISTED_DRAFTS = 20;

/** Drops the oldest drafts of questions not on the list. The newest are kept: a question is off it while its terminal is in
 *  another conversation, and comes back. */
export function keepDraftsOf(open: ReadonlySet<string>): void {
  [...askedDrafts.keys()]
    .filter((id) => !open.has(id))
    .slice(0, -MAX_UNLISTED_DRAFTS)
    .forEach((id) => askedDrafts.delete(id));
}

type Asked = Pick<AskedQuestion, "session" | "id" | "attempts">;

// No reply says nothing of whether it was typed.
async function post({ session, id, attempts }: Asked, act: "answer" | "dismiss", answer: AskAnswer | Record<string, never>): Promise<AskFailure | null> {
  try {
    const res = await fetchWithTimeout(`/api/asked/${encodeURIComponent(session)}/${act}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, attempts, ...answer }),
    });
    if (res.ok) return null;
    const body: unknown = await jsonBody(res);
    return isRecord(body) && isAskFailure(body.reason) ? body.reason : "unknown";
  } catch {
    return "unknown";
  }
}

/** Null when the answer was typed in, or the question is put away. */
export const answerAsked = (asked: Asked, answer: AskAnswer): Promise<AskFailure | null> => post(asked, "answer", answer);
export const putAwayAsked = (asked: Asked): Promise<AskFailure | null> => post(asked, "dismiss", {});

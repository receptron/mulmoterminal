// A collection's action asks the host for its prompt first, and starts its chat with the answer. The plugin hands over the
// prompt alone, so where the user was and which project it was are kept here, from the press until the chat starts.
import { isRecord } from "../../common/isRecord";
import { askedFromHere, type AskedFrom } from "./useChatLauncher";

export interface Press {
  project: string | null;
  collection: string;
  askedFrom: AskedFrom;
}

export function createPressedFor(projectIdOf: () => string | null) {
  const presses = new Map<string, Press>();
  /** `asking` for the prompt of the action of `collection` just pressed. */
  async function fromPress<T extends { ok: true; data: object } | { ok: false }>(collection: string, asking: Promise<T>): Promise<T> {
    const press = { project: projectIdOf(), collection, askedFrom: askedFromHere() };
    const answer = await asking;
    const prompt = answer.ok && isRecord(answer.data) ? answer.data.prompt : undefined;
    if (typeof prompt === "string") {
      presses.set(prompt, press);
      // The chat is started in the same turn as the answer. One started with the same words later is not this press.
      setTimeout(() => presses.get(prompt) === press && presses.delete(prompt));
    }
    return answer;
  }
  return { fromPress, get: (prompt: string) => presses.get(prompt) };
}

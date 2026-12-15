// A codex session started to type a known prompt can be attributed its rollout by that prompt
// instead of by timing. A fresh rollout is otherwise taken when it is the only new one in the
// directory (soleFresh in codex-session.ts), and a session that has not typed yet can be handed
// another chat's — whose transcript, resume and pushes it would then carry. The seed carries the
// session's own id, since two windows of one scheduled skill would otherwise type the same words.
import { readFirstPrompt } from "../../session/transcript/first-prompt.js";
import { codexUserPrompt } from "./codex-user-turn.js";

/** The first prompt a person (or MulmoTerminal for them) sent in a rollout, or null when there is
 *  none yet or the file cannot be read. */
export const readFirstCodexPrompt = (file: string): Promise<string | null> => readFirstPrompt(file, codexUserPrompt);

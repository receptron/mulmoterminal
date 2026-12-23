import type { ToolDefinition } from "gui-chat-protocol";
import { ASK_LIMITS, MAX_ASK_OPTIONS, MIN_ASK_OPTIONS } from "../../../common/askUser.js";

const text = (description: string, limit: number) => ({ type: "string", description: `${description} At most ${limit} characters.` });

export const ASK_USER: ToolDefinition = {
  type: "function",
  name: "askUser",
  description:
    "Ask the user to decide something, with the background they need to decide it without reading this conversation. It appears on MulmoTerminal's Overview, which gathers the questions of every project. Returns at once; the answer arrives later as the user's next message.",
  prompt:
    "Use `askUser` when the work cannot go on without a decision that is really the user's: what the product should do, a trade-off only they can weigh, something hard to undo. " +
    "Do NOT use it for what you can decide yourself, what the code, the docs or the issue already answers, a progress report, or a permission to run a command. Settle small choices with a sensible default and say so in your report. " +
    "The user has NOT read this conversation and may be looking at several projects: write `background` in plain words, in the language they use, with no file names or jargon they would have to look up. Say for each option what choosing it leads to, and always recommend one. " +
    "Add a `figure` only when a picture makes the choice clearer, such as two flows side by side; its `caption` must say the same in words. " +
    "One question at a time: a new one replaces the last. " +
    "Do NOT wait, poll or ask again after calling it: finish your turn. The answer is typed in as the user's next message and begins with 'My answer to'. It may be in their own words rather than one of the options.",
  parameters: {
    type: "object",
    properties: {
      decision: text("What to decide, as one question.", ASK_LIMITS.decision),
      background: text("Why it has to be decided and what is affected, for someone who has not read the conversation.", ASK_LIMITS.background),
      options: {
        type: "array",
        description: `The choices, ${MIN_ASK_OPTIONS} to ${MAX_ASK_OPTIONS}.`,
        items: {
          type: "object",
          properties: {
            label: text("The choice in a few words.", ASK_LIMITS.label),
            consequence: text("What happens when it is chosen, the bad side included.", ASK_LIMITS.consequence),
          },
          required: ["label", "consequence"],
        },
      },
      recommended: { type: "string", description: "The label of the option you recommend." },
      reason: text("Why you recommend it.", ASK_LIMITS.reason),
      figure: {
        type: "object",
        description: "Optional picture.",
        properties: {
          mermaid: text("Mermaid source.", ASK_LIMITS.mermaid),
          caption: text("What the picture says, in words.", ASK_LIMITS.caption),
        },
        required: ["mermaid", "caption"],
      },
    },
    required: ["decision", "background", "options", "recommended", "reason"],
  },
};

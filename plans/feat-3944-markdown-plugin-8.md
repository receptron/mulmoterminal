# feat #3944: presentDocument's source editor and Chat button (markdown-plugin 8)

## What changes

`@mulmoclaude/markdown-plugin` 8.0.0 brings two things to the presentDocument card:

- a source editor, which edits the document in place (receptron/mulmoclaude#3797);
- a **Chat** button, which drafts a diff of the user's edits for the agent (receptron/mulmoclaude#3798).

8.0.0 is a major release because the editor takes six `@codemirror/*` packages from its host as peers.

## Decisions

- **Peers.** MulmoTerminal already declared `lang-markdown` and `state`. This adds the other four: `commands`, `language`, `search` and `view`, at the plugin's ranges.
- **Where the draft goes.** MulmoClaude appends the draft to its composer. A cell has no composer; its input box is the terminal. So the draft is a bracketed paste into the cell the Canvas mirrors, with no CR: the user reads it, adds the instruction and sends it. This is the same bargain a dropped file and a relayed handoff (`pasteText`) already make.
- **Control bytes go first.** The draft carries document text verbatim. A control byte inside it could end the bracketed paste early, and a newline after that would submit. So the draft passes through `sanitizeTerminalLines`, the rule the chat view's send already applies on the server. It moves unchanged into `common/terminalLines.ts`, so the page and the server decide by one function. A draft with nothing printable in it is not pasted.
- **Which cards get the handler.** Only presentDocument cards, MulmoClaude's gate (`composerDraft.ts`): a draft is not sent, but a third-party view could still stage a message the user sends without reading it. The gate is `src/utils/cardDraft.ts`. A card given no handler hides its Chat button.
- **When no card gets it.** A cell that takes no input (a command cell, whose connection is not under the cell's key) passes no handler, so the button is hidden instead of doing nothing.
- **Other Canvas surfaces are left as they are.** The Files canvas and the collection card have no conversation, so they get no handler and show no Chat button.

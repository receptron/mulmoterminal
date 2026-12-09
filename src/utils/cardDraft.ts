// Which Canvas cards may put a draft in the input of the cell they mirror (#3944). Only views this
// repo ships: a draft is not sent, but a third-party view could still stage a message the user sends
// without reading it. MulmoClaude gates its composer by the same rule (composerDraft.ts).
export type DraftHandler = (text: string) => boolean;

/** The handler a card is given, or undefined: a View hides its Chat button when it gets none. */
export function draftHandlerFor(toolName: string, draftingTools: ReadonlySet<string>, handler: DraftHandler | undefined): DraftHandler | undefined {
  return handler !== undefined && draftingTools.has(toolName) ? handler : undefined;
}

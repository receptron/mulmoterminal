// "Open in <app>" from the file tree (#3838): what picking it comes to, with the call and the pane's
// state handed in, so the ordering — a cell changed while the app was drawing — is testable without a pane.

export type OpenInAppOutcome =
  /** Drawn on the cell it was asked for, which is still the one beside the pane: open its Canvas. */
  | { kind: "shown" }
  /** Drawn, but the pane has moved to another cell since: that cell's Canvas is not where the card went. */
  | { kind: "moved" }
  | { kind: "noCell" }
  | { kind: "failed"; error: string };

export interface OpenInAppDeps {
  /** The session of the cell beside the pane, read when the entry is picked. */
  session: string | null | undefined;
  /** Whether the pane is still beside that same cell, asked once the app has answered. */
  stillBeside: () => boolean;
  call: (sessionId: string, appName: string, args: Record<string, unknown>) => Promise<void>;
}

export async function openInApp(deps: OpenInAppDeps, appName: string, args: Record<string, unknown>): Promise<OpenInAppOutcome> {
  const { session } = deps;
  if (!session) return { kind: "noCell" };
  try {
    await deps.call(session, appName, args);
  } catch (err) {
    return { kind: "failed", error: err instanceof Error ? err.message : String(err) };
  }
  return deps.stillBeside() ? { kind: "shown" } : { kind: "moved" };
}

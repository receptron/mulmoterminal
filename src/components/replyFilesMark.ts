// Whether the enlarged cell's header says its last reply named files (#4065), and which files count
// as seen. Seen means the Files pane's strip actually put them on screen for that session: the
// header's own read and the strip's are separate, and only what the strip rendered was looked at.

/** One string per set of files, in reply order. */
export const replyFilesKey = (files: readonly string[]): string => JSON.stringify(files);

/** How many files the mark announces; 0 hides it. */
export function replyFilesMarkCount(files: readonly string[], seenKey: string | null | undefined): number {
  if (files.length === 0) return 0;
  return replyFilesKey(files) === seenKey ? 0 : files.length;
}

export interface StripShown {
  /** The session the strip read, and the files it rendered for it. */
  session: string;
  files: readonly string[];
}

export interface StripVisibility {
  /** Whether the Files pane is on screen, tiled or beside the enlarged cell. */
  paneOnScreen: boolean;
  /** The session the strip is about now (`replyStripSession`), null while it shows none. */
  stripSession: string | null;
}

/** The session and key to record as seen, or null when what the strip reported was not on screen for it. */
export function seenFromStrip(shown: StripShown | null, visibility: StripVisibility): { session: string; key: string } | null {
  if (shown === null || shown.files.length === 0) return null;
  if (!visibility.paneOnScreen || visibility.stripSession !== shown.session) return null;
  return { session: shown.session, key: replyFilesKey(shown.files) };
}

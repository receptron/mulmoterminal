// What a multi-line message may carry into a terminal, decided once for the server (the chat view's
// send) and the page (a card's draft pasted into its cell): both paste it inside a bracketed paste,
// where a control byte could end the paste early or press a key.

// The control bytes a multi-line message may NOT carry: everything in C0/C1 except the tab. A line
// break is not in a line by the time this is applied, and a tab is text inside a bracketed paste.
// eslint-disable-next-line no-control-regex -- intentional: match terminal control bytes (C0/C1) to strip them
const LINE_CONTROL_BYTES_RE = /[\u0000-\u0008\u000A-\u001F\u007F-\u009F]/g;

/** For a message that means its line breaks AND its spaces (the chat view's): pasted code, a table,
 *  a quoted string with two spaces in it. Control bytes are removed, so nothing can end the paste
 *  early or press a key; printable whitespace is left exactly as typed, since collapsing it changes
 *  what was said — indentation is structure, and the chat would show the original while the agent
 *  received something else. The breaks travel inside the bracketed paste, where the TUI reads them
 *  as text rather than as Enter.
 *
 *  Blank lines at either end are dropped, and a message with nothing printable in it is "": the
 *  caller rejects that rather than submit an empty turn. */
export const sanitizeTerminalLines = (text: string): string => {
  const lines = text.split(/\r\n|\r|\n/).map((line) => line.replace(LINE_CONTROL_BYTES_RE, ""));
  const printable = (line: string): boolean => line.trim() !== "";
  const first = lines.findIndex(printable);
  if (first === -1) return "";
  const last = lines.reduce((found, line, index) => (printable(line) ? index : found), first);
  return lines.slice(first, last + 1).join("\n");
};

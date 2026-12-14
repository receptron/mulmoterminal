// What the peer chip puts on the clipboard. Claude Code may name a session by its chat title
// ("1234 draft tasks"), which a pasted-into chat reads as ordinary prose, so the name goes out
// labelled as a session address. English whatever the UI language: the reader is the other agent.
export function peerAddressText(name: string): string {
  return `the Claude Code session named ${JSON.stringify(name)} (reach it with SendMessage)`;
}

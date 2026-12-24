// Sessions at work with nobody watching (#4310): an implementer waits hours with its turn ended, for its review round,
// for CI or for the user, and its reviewer for the next round. Asked anew each time from whoever follows the work, so
// that nothing has to be taken back when the work is over.
type Rule = (sessionId: string) => boolean;

const rules = new Map<string, Rule>();

/** One rule per kind of work: the last one given stands. */
export function keepForWork(kind: string, rule: Rule): void {
  rules.set(kind, rule);
}

export const isKeptForWork = (sessionId: string): boolean => [...rules.values()].some((rule) => rule(sessionId));

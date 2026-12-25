// The Run menu's commands that still run, by where: they are no sessions, so no list of sessions shows them (#4308).
import type { IPty } from "node-pty";

const running = new Map<object, string>();

export function noteCommand(term: Pick<IPty, "onExit">, cwd: string): void {
  running.set(term, cwd);
  term.onExit(() => running.delete(term));
}

export const commandDirs = (): string[] => [...running.values()];

import type { PathKind } from "./plugin-command.js";
export interface PluginEffects {
  fetch: typeof fetch;
  ask: (question: string) => Promise<"yes" | "no" | "unanswered">;
  isTTY: boolean;
  env: Record<string, string | undefined>;
  cwd: string;
  isDirectory: (abs: string) => boolean;
  /** What is at a path, for `plugin add <path>.tgz`; never throws. */
  pathKind: (abs: string) => PathKind;
  out: (line: string) => void;
  err: (line: string) => void;
}
export declare function pathKind(abs: string): PathKind;
export declare function runPluginCommand(args: string[], effects?: PluginEffects): Promise<number>;
export declare function runPlugin(args?: string[]): Promise<void>;

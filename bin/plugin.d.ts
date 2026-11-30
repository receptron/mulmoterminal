export interface PluginEffects {
  fetch: typeof fetch;
  ask: (question: string) => Promise<"yes" | "no" | "unanswered">;
  isTTY: boolean;
  env: Record<string, string | undefined>;
  cwd: string;
  isDirectory: (abs: string) => boolean;
  out: (line: string) => void;
  err: (line: string) => void;
}
export declare function runPluginCommand(args: string[], effects?: PluginEffects): Promise<number>;
export declare function runPlugin(args?: string[]): Promise<void>;

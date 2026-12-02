export declare const DEFAULT_PORT: number;
export declare const APP_USAGE: string;
export declare function portFrom(flagValue: string | undefined, env: Record<string, string | undefined>): { port: number } | { error: string };
export type AppArgs =
  | { help: true }
  | { error: string }
  | { action: "list"; port: number }
  | { action: "describe"; port: number; toolName: string }
  | { action: "call"; port: number; sessionId: string; toolName: string; json: string };
export declare function parseAppArgs(args: string[], env: Record<string, string | undefined>): AppArgs;
export declare function parseArgumentsJson(text: string): { value: Record<string, unknown> } | { error: string };
export declare function listLines(body: unknown): string[];
export declare function describeLines(body: unknown): string[];
export declare function callOutcome(body: unknown): { text: string; exitCode: number };

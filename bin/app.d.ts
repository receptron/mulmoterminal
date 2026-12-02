export interface AppEffects {
  env: Record<string, string | undefined>;
  readStdin: () => Promise<string>;
  requestJson: (url: string, init?: RequestInit) => Promise<unknown>;
  out: (line: string) => void;
  err: (line: string) => void;
}
export declare const defaultEffects: () => AppEffects;
export declare function runAppCommand(args: string[], effects?: AppEffects): Promise<number>;
export declare function runApp(args?: string[]): Promise<void>;

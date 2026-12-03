import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// A compiled worker sits beside its compiled caller and runs as it is. From source the `.js` is absent
// and tsx maps it to the `.ts`, so a process started without tsx (a spec runner) passes it explicitly.
export const workerExecArgv = (entry: URL, execArgv: string[] = process.execArgv, exists: (file: string) => boolean = existsSync): string[] =>
  exists(fileURLToPath(entry)) || execArgv.includes("tsx") ? execArgv : [...execArgv, "--import", "tsx"];

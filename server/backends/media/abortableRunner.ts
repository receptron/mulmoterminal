import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isRecord } from "../../../common/isRecord.js";

// mulmorecast's command runner, stopped by a signal: what makes a render and its captions cancellable.

const execFileAsync = promisify(execFile);
/** ffmpeg's messages for a long render; more is a runaway log, not a diagnosis. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

const trimmedOutput = (error: unknown, stream: "stderr" | "stdout"): string =>
  isRecord(error) && typeof error[stream] === "string" ? error[stream].trim() : "";

// claude prints why it stopped (a usage limit, a login) on stdout, leaving stderr empty.
const describeFailure = (error: unknown): string =>
  trimmedOutput(error, "stderr") || trimmedOutput(error, "stdout") || (error instanceof Error ? error.message : String(error));

/** Runs a command until `signal` aborts, in `cwd` when given; `input` goes to its stdin, as mulmorecast sends a prompt
 *  to `claude`. */
export const runUntil =
  (signal: AbortSignal, cwd?: string) =>
  async (command: string, args: readonly string[], input?: string): Promise<string> => {
    try {
      const pending = execFileAsync(command, [...args], { signal, cwd, maxBuffer: MAX_OUTPUT_BYTES, encoding: "utf8" });
      const stdinErrors: Error[] = [];
      if (input !== undefined) {
        // A child that exits early closes the pipe: its failure exit is reported, and a success is not trusted.
        pending.child.stdin?.on("error", (error) => stdinErrors.push(error));
        pending.child.stdin?.end(input);
      }
      const { stdout } = await pending;
      const stdinError = stdinErrors.at(0);
      if (stdinError !== undefined) throw new Error("it exited before reading all of its input", { cause: stdinError });
      return stdout;
    } catch (error) {
      throw new Error(`${command} failed: ${describeFailure(error)}`, { cause: error });
    }
  };

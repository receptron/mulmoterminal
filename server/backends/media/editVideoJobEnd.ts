import { briefError } from "./editVideoAutoEditJob.js";

/** How work that threw ended: cancelled when its signal had aborted, failed otherwise. */
export type JobEnd = { state: "cancelled" } | { state: "failed"; error: string };

export const jobEnd = (signal: AbortSignal, error: unknown): JobEnd =>
  signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) };

interface AbortableJob<Status> {
  status: Status;
  abort: AbortController | null;
}

/**
 * Runs a job's work and leaves its last status: what `done` makes of the result, or how it ended when the work threw.
 * `done` runs in the same turn as the result arrives, so nothing sees the job between the two.
 */
export async function settleJob<Made, Status>(
  job: AbortableJob<Status | JobEnd>,
  abort: AbortController,
  make: () => Promise<Made>,
  done: (made: Made) => Status,
): Promise<void> {
  try {
    job.status = done(await make());
  } catch (error) {
    job.status = jobEnd(abort.signal, error);
  } finally {
    job.abort = null;
  }
}

export const statusOf = <Status>(jobs: ReadonlyMap<string, { status: Status }>, videoPath: string): Status | { state: "idle" } =>
  jobs.get(videoPath)?.status ?? { state: "idle" };

/** Aborts the video's job, if one runs, and answers its status as it stands. */
export function cancelJob<Status>(jobs: ReadonlyMap<string, AbortableJob<Status>>, videoPath: string): Status | { state: "idle" } {
  const job = jobs.get(videoPath);
  job?.abort?.abort();
  return job?.status ?? { state: "idle" };
}

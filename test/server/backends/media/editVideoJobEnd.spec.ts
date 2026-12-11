// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cancelJob, jobEnd, settleJob, statusOf, type JobEnd } from "../../../../server/backends/media/editVideoJobEnd";

const aborted = (): AbortSignal => {
  const controller = new AbortController();
  controller.abort();
  return controller.signal;
};

describe("jobEnd", () => {
  it.each([new Error("disk full"), "plain text", 0, null, undefined, { message: "m" }])("calls work that threw while running failed: %o", (error) => {
    const ended = jobEnd(new AbortController().signal, error);
    expect(ended.state).toBe("failed");
    expect(ended).toHaveProperty("error", expect.any(String));
  });

  it.each([new Error("aborted"), "anything", undefined])("calls it cancelled once its signal aborted, whatever it threw: %o", (error) => {
    expect(jobEnd(aborted(), error)).toEqual({ state: "cancelled" });
  });
});

type Status = { state: "working" } | { state: "done"; value: number } | JobEnd;
const doneWith = (value: number): Status => ({ state: "done", value });
interface Job {
  status: Status;
  abort: AbortController | null;
}
const newJob = () => {
  const abort = new AbortController();
  const job: Job = { status: { state: "working" }, abort };
  return { abort, job };
};

describe("settleJob", () => {
  // The routes read the status between turns; a done status a turn late would answer "working" for a job that ended.
  it("sets the done status in the same turn the work resolves", async () => {
    const { abort, job } = newJob();
    const seen: Status[] = [];
    const made = Promise.resolve(41);
    void made.then(() => queueMicrotask(() => seen.push(job.status)));
    await settleJob(
      job,
      abort,
      () => made,
      (value) => doneWith(value + 1),
    );
    expect(seen).toEqual([{ state: "done", value: 42 }]);
    expect(job.abort).toBeNull();
  });

  it("leaves how it ended when the work rejects, throws before its promise, or its result cannot be read", async () => {
    const cases: Array<() => Promise<number>> = [
      () => Promise.reject(new Error("no")),
      () => {
        throw new Error("sync");
      },
    ];
    for (const make of cases) {
      const { abort, job } = newJob();
      await settleJob(job, abort, make, doneWith);
      expect([job.status.state, job.abort]).toEqual(["failed", null]);
    }
    const { abort, job } = newJob();
    await settleJob(
      job,
      abort,
      async () => 1,
      () => {
        throw new Error("unreadable");
      },
    );
    expect(job.status).toEqual({ state: "failed", error: expect.stringContaining("unreadable") });
  });

  it("calls it cancelled when the work rejects after an abort", async () => {
    const { abort, job } = newJob();
    abort.abort();
    await settleJob(job, abort, () => Promise.reject(new Error("stopped")), doneWith);
    expect(job.status).toEqual({ state: "cancelled" });
  });
});

describe("statusOf and cancelJob", () => {
  it("answers idle for a video with no job, and aborts nothing", () => {
    const jobs = new Map<string, Job>();
    expect(statusOf(jobs, "/v.mp4")).toEqual({ state: "idle" });
    expect(cancelJob(jobs, "/v.mp4")).toEqual({ state: "idle" });
  });

  it("aborts a running job and answers its status as it stands", () => {
    const { abort, job } = newJob();
    const jobs = new Map([["/v.mp4", job]]);
    expect(cancelJob(jobs, "/v.mp4")).toEqual({ state: "working" });
    expect(abort.signal.aborted).toBe(true);
    expect(statusOf(jobs, "/v.mp4")).toBe(job.status);
  });

  it("cancels a finished job without failing", () => {
    const { job } = newJob();
    job.abort = null;
    job.status = { state: "done", value: 1 };
    expect(cancelJob(new Map([["/v.mp4", job]]), "/v.mp4")).toEqual({ state: "done", value: 1 });
  });
});

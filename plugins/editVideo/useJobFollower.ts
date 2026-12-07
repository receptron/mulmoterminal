import { onBeforeUnmount, onMounted, shallowRef, type ShallowRef } from "vue";
import { POLL_INTERVAL_MS } from "./useAutoEdit";

// A server job of the card's video, followed: answers are applied in the order they were asked, the job is asked again
// while it runs, and nothing is applied once the card closed. A job started before the card opened is found again.

export interface JobKind<S> {
  read: (videoPath: string) => Promise<S>;
  running: (status: S) => boolean;
  idle: (status: S) => boolean;
}

export interface JobFollower<S> {
  status: ShallowRef<S | null>;
  /** Applies the answer to `request`, then asks again until the job no longer runs. */
  settle: (videoPath: string, request: () => Promise<S>) => Promise<void>;
}

export function useJobFollower<S>(videoPath: () => string | null, kind: JobKind<S>): JobFollower<S> {
  const status = shallowRef<S | null>(null);
  const closed = { now: false, polling: false };
  /** Requests numbered as they are sent: an answer to an older request than one already applied is out of date. */
  const tickets = { sent: 0, applied: 0 };
  const wait = () => new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  const running = () => status.value !== null && kind.running(status.value);

  async function ask(request: () => Promise<S>): Promise<S | null> {
    const ticket = ++tickets.sent;
    const answer = await request();
    if (closed.now || ticket < tickets.applied) return null;
    tickets.applied = ticket;
    return answer;
  }

  /** Asks again until the job is no longer running; one follower at a time, however many answers started one. */
  async function follow(video: string): Promise<void> {
    if (closed.polling || closed.now || !running()) return;
    closed.polling = true;
    await wait();
    const next = closed.now ? null : await ask(() => kind.read(video));
    closed.polling = false;
    // A dropped answer ends nothing: whoever was turned away while this one asked relies on it to keep asking.
    if (next !== null) status.value = next;
    await follow(video);
  }

  async function settle(video: string, request: () => Promise<S>): Promise<void> {
    const next = await ask(request);
    if (next === null) return;
    status.value = next;
    await follow(video);
  }

  onMounted(async () => {
    const video = videoPath();
    if (video === null) return;
    const found = await ask(() => kind.read(video));
    if (found === null || kind.idle(found)) return;
    status.value = found;
    await follow(video);
  });
  onBeforeUnmount(() => {
    closed.now = true;
  });
  return { status, settle };
}

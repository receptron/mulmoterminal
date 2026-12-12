import { isRecord } from "../../common/isRecord";
import { changedAtOf } from "../../common/activityChangedAt";
import { backgroundOf } from "../../common/activityBackground";
import { activityStatus } from "../components/attentionStatus";
// Pure parse of a "sessions" pub/sub payload into an attention-state update, so the
// grid can track a cell's blocked/done even while the cell is OFF-PAGE (unmounted).
// The payload carries dev-terminal (grid) activity that the /api/sessions list drops,
// and isn't capped by the list limit. Kept pure + separate for unit testing.

/** One session's activity as the server reports it, with the server's time of its last change. */
export interface ActivityReading {
  working: boolean;
  waiting: boolean;
  event: string | null;
  // Background tasks the last turn left running (#3977); 0 from a server that does not send it.
  background: number;
  changedAt: number | null;
}

/** What the grid keeps per session: the activity, and since when it has been in its current
 *  attention state (`activityStatus`). Null when that is not known. */
export interface CellActivity {
  working: boolean;
  waiting: boolean;
  event: string | null;
  background: number;
  since: number | null;
}

/** One session's attention state, read off an untrusted body. The seed endpoint answers a MAP of
 *  id -> this, with no `id` inside each value, so parseSessionActivityPayload (which keys on `id`)
 *  is the wrong reader for it. */
export function readCellActivity(value: unknown): ActivityReading | null {
  if (!isRecord(value)) return null;
  return {
    working: !!value.working,
    waiting: !!value.waiting,
    event: typeof value.event === "string" ? value.event : null,
    background: backgroundOf(value.background),
    changedAt: changedAtOf(value.changedAt),
  };
}

const statusOf = (a: { working: boolean; waiting: boolean; event: string | null; background: number }) =>
  activityStatus(a.working, a.waiting, a.event, a.background);

/** The record after `next` arrives. `since` moves only when the attention state changes: a row
 *  republished for a new memo or title, or a flag flip that leaves the state as it was, keeps it.
 *  When it moves it takes the server's stamp. The server stamps every transition it sees, so a
 *  row without one is a state restored with no time: never "now", or it sorts as the newest. */
export function foldCellActivity(prev: CellActivity | undefined, next: ActivityReading): CellActivity {
  const { working, waiting, event, background } = next;
  const stays = prev !== undefined && statusOf(prev) === statusOf(next);
  const since = stays ? (prev.since ?? next.changedAt) : next.changedAt;
  return { working, waiting, event, background, since };
}

export type SessionActivityUpdate = { id: string; closed: true } | { id: string; activity: ActivityReading };

export function parseSessionActivityPayload(data: unknown): SessionActivityUpdate | null {
  if (!isRecord(data)) return null;
  const d = data;
  if (typeof d.id !== "string") return null;
  // A "closed" push means the session's PTY was reaped — drop it (no attention).
  if (d.event === "closed") return { id: d.id, closed: true };
  return {
    id: d.id,
    activity: {
      working: !!d.working,
      waiting: !!d.waiting,
      event: typeof d.event === "string" ? d.event : null,
      background: backgroundOf(d.background),
      changedAt: changedAtOf(d.changedAt),
    },
  };
}

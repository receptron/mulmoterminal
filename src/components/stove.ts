// The stove above the roster: one burner per project, from the rows below it (#4387).
import type { ProjectRepo } from "../../common/dirProject";
import type { AttentionStatus } from "./attentionStatus";
import type { Burner, BurnerLevel } from "./burner";

export interface StoveRow {
  uid: number;
  project: ProjectRepo | null;
  status: AttentionStatus;
  burner: Burner | null;
  parked: boolean;
}

export interface StoveProject {
  key: string;
  label: string;
  name: string;
  /** Of its hottest session. */
  burner: Burner | null;
  /** The hottest session is one the user set aside, which must not move. */
  still: boolean;
  /** What the burner's place shows when nothing is lit. */
  status: AttentionStatus;
  needsYou: boolean;
  /** Rows of the project, whatever they are at: its clones and worktrees share the burner. */
  sessions: number;
  /** The session a click enlarges. */
  uid: number;
}

const HEAT: Record<BurnerLevel, number> = { simmer: 1, cook: 2, burn: 3 };
const heatOf = (row: StoveRow): number => (row.burner ? HEAT[row.burner.level] : 0);
const URGENCY: Record<AttentionStatus, number> = { blocked: 3, done: 2, working: 1, idle: 0 };

const top = (rows: readonly StoveRow[], score: (row: StoveRow) => number): StoveRow[] => {
  const best = Math.max(...rows.map(score));
  return rows.filter((row) => score(row) === best);
};

/** The one waiting on the user, else the hottest, else the one that finished. */
const wanted = (rows: readonly StoveRow[]): StoveRow[] => {
  const blocked = rows.filter((row) => row.status === "blocked");
  if (blocked.length > 0) return blocked;
  return top(rows, rows.some((row) => row.burner) ? heatOf : (row) => URGENCY[row.status]);
};

/** The next one after the enlarged session, so that pressing again walks through several that are equal. */
const nextOf = (rows: readonly StoveRow[], expandedUid: number | null): number | undefined => {
  const at = rows.findIndex((row) => row.uid === expandedUid);
  return rows[(at + 1) % rows.length]?.uid;
};

const lastSegment = (name: string): string => name.split(/[/\\]/).filter(Boolean).at(-1) ?? name;

/** Short names, whole where two projects would share one. */
const labelsOf = (projects: readonly ProjectRepo[]): string[] => {
  const short = projects.map(({ name }) => lastSegment(name));
  return projects.map(({ name }, i) => (short.filter((other) => other === short[i]).length > 1 ? name : (short[i] ?? name)));
};

export function stoveOf(rows: readonly StoveRow[], expandedUid: number | null): StoveProject[] {
  const groups = new Map<string, { project: ProjectRepo; rows: StoveRow[] }>();
  rows.forEach((row) => {
    if (!row.project) return;
    const group = groups.get(row.project.key) ?? { project: row.project, rows: [] };
    group.rows.push(row);
    groups.set(row.project.key, group);
  });
  const all = [...groups.values()];
  const labels = labelsOf(all.map(({ project }) => project));
  return all.flatMap(({ project, rows: own }, i) => {
    const hottest = top(own, heatOf);
    const uid = nextOf(wanted(own), expandedUid);
    const [mostUrgent] = top(own, (row) => URGENCY[row.status]);
    if (uid === undefined || !mostUrgent) return [];
    return {
      key: project.key,
      name: project.name,
      label: labels[i] ?? project.name,
      burner: hottest[0]?.burner ?? null,
      still: hottest.every((row) => row.parked),
      status: mostUrgent.status,
      needsYou: mostUrgent.status === "blocked",
      sessions: own.length,
      uid,
    };
  });
}

/** One burner over one project's rows would only repeat them. */
export const showsStove = (projects: readonly StoveProject[]): boolean => projects.length > 1;

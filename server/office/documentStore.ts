// Where MulmoOffice's documents are kept on disk: one directory per document under the host's own
// home, holding the record and a copy of each version. The file the user sees stays where the tool
// that made it wrote it, in the workspace.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { OFFICE_DOCUMENT_KINDS } from "../../common/officeDocuments.js";
import { isRecord } from "../../common/isRecord.js";
import type { DocRecord, DocVersion } from "./documentRecord.js";

const RECORD_FILE = "doc.json";
const VERSIONS_DIR = "versions";
// A file past this is not copied: a version of it would cost more than it is worth going back to.
const BODY_MAX_BYTES = 20 * 1024 * 1024;

export interface Body {
  text: string;
  digest: string;
}

export const digestOf = (text: string): string => createHash("sha256").update(text).digest("hex");

/** The file as it is now, or null when it is gone, unreadable or too large to version. */
export async function readBody(file: string): Promise<Body | null> {
  try {
    const bytes = await readFile(file);
    if (bytes.byteLength > BODY_MAX_BYTES) return null;
    const text = bytes.toString("utf8");
    return { text, digest: digestOf(text) };
  } catch {
    return null;
  }
}

const isVersion = (value: unknown): value is DocVersion =>
  isRecord(value) &&
  typeof value.n === "number" &&
  typeof value.at === "number" &&
  typeof value.digest === "string" &&
  (value.by === "agent" || value.by === "user") &&
  (value.session === undefined || typeof value.session === "string");

const isNote = (value: unknown): value is DocRecord["notes"][number] =>
  isRecord(value) && typeof value.session === "string" && typeof value.at === "number" && typeof value.text === "string";

const numberOrNull = (value: unknown): boolean => value === null || typeof value === "number";

const isSession = (value: unknown): value is DocRecord["sessions"][number] =>
  isRecord(value) && typeof value.id === "string" && numberOrNull(value.seen) && numberOrNull(value.base);

function recordOf(value: unknown): DocRecord | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.title !== "string" || typeof value.file !== "string") return null;
  const kind = OFFICE_DOCUMENT_KINDS.find((known) => known === value.kind);
  const card = value.card;
  if (!kind || !isRecord(card) || typeof card.toolName !== "string" || !Array.isArray(value.versions)) return null;
  return {
    id: value.id,
    title: value.title,
    kind,
    file: value.file,
    card: { toolName: card.toolName, data: card.data, ...(typeof card.title === "string" ? { title: card.title } : {}) },
    createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
    versions: value.versions.filter(isVersion),
    notes: Array.isArray(value.notes) ? value.notes.filter(isNote) : [],
    sessions: Array.isArray(value.sessions) ? value.sessions.filter(isSession) : [],
  };
}

export interface DocumentStore {
  all: () => Promise<DocRecord[]>;
  get: (id: string) => Promise<DocRecord | null>;
  /** Write the record, and with `body` keep it as the newest version's copy. Copies of versions the
   *  record no longer lists are removed. */
  save: (doc: DocRecord, body?: Body) => Promise<void>;
  /** Where version `n`'s copy is, whether or not it is still there. */
  versionFile: (doc: DocRecord, n: number) => string;
  readVersion: (doc: DocRecord, n: number) => Promise<string | null>;
}

export function createDocumentStore(root: string): DocumentStore {
  let loaded: Promise<Map<string, DocRecord>> | null = null;
  const dirOf = (id: string): string => path.join(root, id);
  const versionFile = (doc: DocRecord, n: number): string => path.join(dirOf(doc.id), VERSIONS_DIR, `${n}${path.extname(doc.file)}`);

  async function readRecord(id: string): Promise<DocRecord | null> {
    try {
      return recordOf(JSON.parse(await readFile(path.join(dirOf(id), RECORD_FILE), "utf8")));
    } catch {
      return null;
    }
  }

  async function load(): Promise<Map<string, DocRecord>> {
    const ids = await readdir(root).catch(() => []);
    const records = await Promise.all(ids.map(readRecord));
    return new Map(records.filter((doc): doc is DocRecord => doc !== null).map((doc) => [doc.id, doc]));
  }

  const index = (): Promise<Map<string, DocRecord>> => {
    loaded ??= load();
    return loaded;
  };

  async function pruneVersions(doc: DocRecord): Promise<void> {
    const dir = path.join(dirOf(doc.id), VERSIONS_DIR);
    const kept = new Set(doc.versions.map((version) => path.basename(versionFile(doc, version.n))));
    const present = await readdir(dir).catch(() => []);
    await Promise.all(present.filter((name) => !kept.has(name)).map((name) => rm(path.join(dir, name), { force: true })));
  }

  return {
    all: async () => [...(await index()).values()],
    get: async (id) => (await index()).get(id) ?? null,
    versionFile,
    readVersion: (doc, n) => readFile(versionFile(doc, n), "utf8").catch(() => null),
    async save(doc, body) {
      const records = await index();
      await mkdir(path.join(dirOf(doc.id), VERSIONS_DIR), { recursive: true });
      const newest = doc.versions.at(-1);
      if (body && newest && newest.digest === body.digest) await writeFile(versionFile(doc, newest.n), body.text);
      // Written beside the record and moved over it, so a stop half way leaves the record that was
      // there, and remembered only once it is on disk.
      const file = path.join(dirOf(doc.id), RECORD_FILE);
      await writeFile(`${file}.tmp`, JSON.stringify(doc, null, 2));
      await rename(`${file}.tmp`, file);
      records.set(doc.id, doc);
      await pruneVersions(doc);
    },
  };
}

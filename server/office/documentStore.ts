// Where MulmoOffice's documents are kept on disk: one directory per document under the host's own
// home, holding the record and a copy of each version. The file the user sees stays where the tool
// that made it wrote it, in the workspace.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { OFFICE_DOCUMENT_KINDS } from "../../common/officeDocuments.js";
import { isRecord } from "../../common/isRecord.js";
import type { DocRecord, DocVersion } from "./documentRecord.js";
import { copiesToPrune, copyOfVersion } from "./versionCopies.js";
import { isStoreId, storeDir } from "./storeId.js";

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
  /** Version `n`'s copy and where it is, or null when there is none. */
  readVersion: (doc: DocRecord, n: number) => Promise<{ file: string; text: string } | null>;
  /** Forget the document: its record and its copies of versions. The file in the workspace is not
   *  touched. False when there is no such document. */
  remove: (id: string) => Promise<boolean>;
}

export function createDocumentStore(root: string): DocumentStore {
  let loaded: Promise<Map<string, DocRecord>> | null = null;
  const dirOf = (id: string): string => storeDir(root, id);
  const versionsDir = (doc: DocRecord): string => path.join(dirOf(doc.id), VERSIONS_DIR);
  const copies = (doc: DocRecord): Promise<string[]> => readdir(versionsDir(doc)).catch(() => []);

  // A record counts only in the directory named by its own id: the id is what later becomes a path to
  // write or remove, and one that says otherwise (`../elsewhere`) would point outside the store.
  async function readRecord(name: string): Promise<DocRecord | null> {
    try {
      const doc = recordOf(JSON.parse(await readFile(path.join(dirOf(name), RECORD_FILE), "utf8")));
      return doc?.id === name ? doc : null;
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
    const kept = new Set(doc.versions.map((version) => version.n));
    const stale = copiesToPrune(await copies(doc), kept, path.extname(doc.file));
    await Promise.all(stale.map((name) => rm(path.join(versionsDir(doc), name), { force: true })));
  }

  async function readVersion(doc: DocRecord, n: number): Promise<{ file: string; text: string } | null> {
    const name = copyOfVersion(await copies(doc), n, path.extname(doc.file));
    if (name === null) return null;
    const file = path.join(versionsDir(doc), name);
    const text = await readFile(file, "utf8").catch(() => null);
    return text === null ? null : { file, text };
  }

  return {
    all: async () => [...(await index()).values()],
    get: async (id) => (await index()).get(id) ?? null,
    readVersion,
    async save(doc, body) {
      const records = await index();
      await mkdir(versionsDir(doc), { recursive: true });
      const newest = doc.versions.at(-1);
      if (body && newest && newest.digest === body.digest) await writeFile(path.join(versionsDir(doc), `${newest.n}${path.extname(doc.file)}`), body.text);
      // Written beside the record and moved over it, so a stop half way leaves the record that was
      // there, and remembered only once it is on disk.
      const file = path.join(dirOf(doc.id), RECORD_FILE);
      await writeFile(`${file}.tmp`, JSON.stringify(doc, null, 2));
      await rename(`${file}.tmp`, file);
      records.set(doc.id, doc);
      await pruneVersions(doc);
    },
    // Only an id the store itself listed is turned into a directory to remove, never one as asked.
    async remove(id) {
      const records = await index();
      const doc = isStoreId(id) ? records.get(id) : undefined;
      if (!doc) return false;
      await rm(dirOf(doc.id), { recursive: true, force: true });
      records.delete(doc.id);
      return true;
    },
  };
}

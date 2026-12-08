// The gatecrasher policy Preview reads the two documents beside the opened policy.json. Each is read
// as the opened file was: resolved under the same base, refused when a link on the way leads out, and
// read only through a descriptor the containment check still names (verifiedRead.ts).
import fs from "node:fs";
import os from "node:os";
import { hasErrnoCode } from "../errors.js";
import { resolveContained } from "./pathContainment.js";
import { readVerified } from "./verifiedRead.js";
import { losslessText } from "./editableText.js";
import type { ServedDoc } from "./mdImageSrc.js";
import { MODEL_FILE, readPolicyDocuments, SURFACE_FILE, type SiblingText } from "./gatecrasherPolicyRead.js";
import { gatecrasherPolicyParts } from "./gatecrasherPolicyDoc.js";
import { gatecrasherLabelsFor } from "./gatecrasherLabels.js";
import type { PreviewTheme } from "../../common/previewTheme.js";
import type { RenderedParts } from "./renderedDoc.js";

const UNREADABLE: SiblingText = { kind: "unreadable" };

function readContained(base: string, rel: string, maxBytes: number): SiblingText {
  const recheck = () => resolveContained(base, rel, os.homedir());
  const abs = recheck();
  if (!abs) return UNREADABLE;
  const stat = fs.statSync(abs);
  if (!stat.isFile() || stat.size > maxBytes) return UNREADABLE;
  const bytes = readVerified(abs, recheck);
  const text = bytes === null ? null : losslessText(bytes);
  return text === null ? UNREADABLE : { kind: "text", text };
}

/** `name` in the served document's own folder, or why it could not be had. */
export function readSibling(doc: ServedDoc, name: string, maxBytes: number): SiblingText {
  const rel = doc.dirRel ? `${doc.dirRel}/${name}` : name;
  try {
    return readContained(doc.base, rel, maxBytes);
  } catch (error) {
    return hasErrnoCode(error) && error.code === "ENOENT" ? { kind: "missing" } : UNREADABLE;
  }
}

/** The Preview of an opened `.gatecrasher/policy.json`, with its siblings read beside it. */
export const gatecrasherPolicyBody =
  (maxBytes: number) =>
  (text: string, _title: string, doc: ServedDoc, theme: PreviewTheme | null, language: unknown): RenderedParts => {
    const state = readPolicyDocuments({ policy: text, model: readSibling(doc, MODEL_FILE, maxBytes), surface: readSibling(doc, SURFACE_FILE, maxBytes) });
    return gatecrasherPolicyParts(state, gatecrasherLabelsFor(language), theme);
  };

// A PDF of a dropped .pptx, made by LibreOffice when it is installed, so the agent reads the slides
// directly instead of unpacking the zip. No LibreOffice answers null quietly, since it is an optional
// install; a failed, timed-out or empty conversion answers null with a warning. The caller keeps the
// .pptx either way. Creating or removing the working directory can still throw, to the caller.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fsBinaryProbe, type BinaryProbe } from "../infra/process/has-binary.js";
import { libreOfficeCandidates } from "./libreOfficeCandidates.js";
import { runBounded, type BoundedRun } from "./runBounded.js";

export const CONVERSION_TIMEOUT_MS = 120_000;
const RM_RETRIES = 3;
const RM_RETRY_DELAY_MS = 200;
const INPUT_NAME = "input.pptx";
const OUTPUT_NAME = "input.pdf";

type Run = (bin: string, args: string[], timeoutMs: number) => Promise<BoundedRun>;

export interface PptxToPdfDeps {
  candidates?: () => string[];
  probe?: BinaryProbe;
  run?: Run;
}

// A regular file this process may execute: a directory on PATH named `soffice` must not win.
export const findLibreOffice = (candidates: string[], probe: BinaryProbe): string | null =>
  candidates.find((candidate) => probe.isFile(candidate) && probe.isExecutable(candidate)) ?? null;

// Its own profile per run: on the default one, a second soffice hands the job to a LibreOffice
// already open on the desktop instead of converting.
export const conversionArgs = (dir: string): string[] => [
  `-env:UserInstallation=${pathToFileURL(path.join(dir, "profile")).href}`,
  "--headless",
  "--convert-to",
  "pdf",
  "--outdir",
  dir,
  path.join(dir, INPUT_NAME),
];

async function convertIn(dir: string, bin: string, bytes: Buffer, run: Run): Promise<Buffer | null> {
  await writeFile(path.join(dir, INPUT_NAME), bytes);
  const result = await run(bin, conversionArgs(dir), CONVERSION_TIMEOUT_MS);
  if (result.timedOut || result.status !== 0) {
    console.warn(`[attachments] LibreOffice (${bin}) could not convert a .pptx${result.timedOut ? " in time" : ""}: ${result.stderr.trim()}`);
    return null;
  }
  const pdf = await readFile(path.join(dir, OUTPUT_NAME));
  if (pdf.length > 0) return pdf;
  console.warn(`[attachments] LibreOffice (${bin}) wrote an empty PDF`);
  return null;
}

export async function convertPptxToPdf(bytes: Buffer, deps: PptxToPdfDeps = {}): Promise<Buffer | null> {
  const candidates = deps.candidates?.() ?? libreOfficeCandidates(process.env, process.platform);
  const bin = findLibreOffice(candidates, deps.probe ?? fsBinaryProbe);
  if (bin === null) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), "mulmoterminal-pptx-"));
  try {
    return await convertIn(dir, bin, bytes, deps.run ?? runBounded);
  } catch (err) {
    console.warn("[attachments] a .pptx could not be converted to PDF:", err);
    return null;
  } finally {
    // Retries ride out a file Windows still holds open for a moment after its process ended.
    await rm(dir, { recursive: true, force: true, maxRetries: RM_RETRIES, retryDelay: RM_RETRY_DELAY_MS });
  }
}

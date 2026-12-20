// A PDF of a dropped .pptx, made by LibreOffice when it is installed, so the agent reads the slides
// directly instead of unpacking the zip. Anything going wrong answers null: the caller keeps the .pptx.
import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnCaptureAsync, type Captured } from "../infra/process/spawnCapture.js";
import { libreOfficeCandidates } from "./libreOfficeCandidates.js";

const CONVERSION_TIMEOUT_MS = 120_000;
const INPUT_NAME = "input.pptx";
const OUTPUT_NAME = "input.pdf";

export interface PptxToPdfDeps {
  candidates?: () => string[];
  isExecutable?: (file: string) => Promise<boolean>;
  run?: (bin: string, args: string[], timeoutMs: number) => Promise<Captured>;
}

const isExecutableFile = async (file: string): Promise<boolean> => {
  try {
    await access(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export async function findLibreOffice(candidates: string[], isExecutable: (file: string) => Promise<boolean>): Promise<string | null> {
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) return candidate;
  }
  return null;
}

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

async function convertIn(dir: string, bin: string, bytes: Buffer, run: NonNullable<PptxToPdfDeps["run"]>): Promise<Buffer | null> {
  await writeFile(path.join(dir, INPUT_NAME), bytes);
  const result = await run(bin, conversionArgs(dir), CONVERSION_TIMEOUT_MS);
  if (result.status !== 0) {
    console.warn(`[attachments] LibreOffice (${bin}) could not convert a .pptx: ${result.stderr.trim()}`);
    return null;
  }
  return readFile(path.join(dir, OUTPUT_NAME));
}

export async function convertPptxToPdf(bytes: Buffer, deps: PptxToPdfDeps = {}): Promise<Buffer | null> {
  const candidates = deps.candidates?.() ?? libreOfficeCandidates(process.env.PATH, process.platform);
  const bin = await findLibreOffice(candidates, deps.isExecutable ?? isExecutableFile);
  if (bin === null) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), "mulmoterminal-pptx-"));
  try {
    return await convertIn(dir, bin, bytes, deps.run ?? ((file, args, timeoutMs) => spawnCaptureAsync(file, args, { timeoutMs })));
  } catch (err) {
    console.warn("[attachments] a .pptx could not be converted to PDF:", err);
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

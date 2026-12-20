// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CONVERSION_TIMEOUT_MS, conversionArgs, convertPptxToPdf, findLibreOffice } from "../../../server/office/pptxToPdf";
import { runBounded, type BoundedRun } from "../../../server/office/runBounded";

const PDF = Buffer.from("%PDF-1.7 slides");
const ok: BoundedRun = { status: 0, stderr: "", timedOut: false };
const outdirOf = (args: string[]): string => args[args.indexOf("--outdir") + 1] ?? "";

// Stands in for soffice: reads its own arguments for the output directory and writes the PDF there.
const fakeSoffice = (output: Buffer | null, result: BoundedRun = ok) => {
  const seen: { bin: string; args: string[]; timeoutMs: number; input: Buffer }[] = [];
  const run = vi.fn(async (bin: string, args: string[], timeoutMs: number) => {
    const dir = outdirOf(args);
    seen.push({ bin, args, timeoutMs, input: readFileSync(path.join(dir, "input.pptx")) });
    if (output !== null) writeFileSync(path.join(dir, "input.pdf"), output);
    return result;
  });
  return { run, seen };
};

const deps = (run: ReturnType<typeof fakeSoffice>["run"], found: string | null = "/opt/lo/soffice") => ({
  candidates: () => ["/nowhere/soffice", "/opt/lo/soffice"],
  probe: { isFile: (file: string) => file === found, isExecutable: () => true },
  run,
});

afterEach(() => vi.restoreAllMocks());

describe("findLibreOffice", () => {
  it("takes the first candidate that is a regular file this process may execute", () => {
    const probe = { isFile: (file: string) => file !== "/dir", isExecutable: (file: string) => file !== "/noexec" };
    expect(findLibreOffice(["/dir", "/noexec", "/ok", "/later"], probe)).toBe("/ok");
  });

  it("finds nothing among none, or none usable", () => {
    expect(findLibreOffice([], { isFile: () => true, isExecutable: () => true })).toBeNull();
    expect(findLibreOffice(["/a"], { isFile: () => false, isExecutable: () => true })).toBeNull();
  });
});

describe("conversionArgs", () => {
  it("converts input.pptx to PDF into the same directory, headless, on a profile kept there", () => {
    const dir = path.join(os.tmpdir(), "conversion-args");
    expect(conversionArgs(dir)).toEqual([
      `-env:UserInstallation=${pathToFileURL(path.join(dir, "profile")).href}`,
      "--headless",
      "--convert-to",
      "pdf",
      "--outdir",
      dir,
      path.join(dir, "input.pptx"),
    ]);
  });
});

describe("convertPptxToPdf", () => {
  it("hands LibreOffice the bytes under the deadline and answers the PDF it wrote", async () => {
    const soffice = fakeSoffice(PDF);
    expect(await convertPptxToPdf(Buffer.from("pptx bytes"), deps(soffice.run))).toEqual(PDF);
    expect(soffice.seen[0]?.bin).toBe("/opt/lo/soffice");
    expect(soffice.seen[0]?.input.toString()).toBe("pptx bytes");
    expect(soffice.seen[0]?.timeoutMs).toBe(CONVERSION_TIMEOUT_MS);
  });

  it("hands the runner every argument, the profile included, for the directory it made", async () => {
    const soffice = fakeSoffice(PDF);
    await convertPptxToPdf(Buffer.from("x"), deps(soffice.run));
    const args = soffice.seen[0]?.args ?? [];
    expect(args).toEqual(conversionArgs(outdirOf(args)));
  });

  it("removes its working directory afterwards, whatever the outcome", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const soffice of [fakeSoffice(PDF), fakeSoffice(null), fakeSoffice(null, { status: 1, stderr: "boom", timedOut: false })]) {
      await convertPptxToPdf(Buffer.from("x"), deps(soffice.run));
      expect(existsSync(outdirOf(soffice.seen[0]?.args ?? []))).toBe(false);
    }
  });

  it("answers null quietly without running anything when LibreOffice is not installed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const soffice = fakeSoffice(PDF);
    expect(await convertPptxToPdf(Buffer.from("x"), deps(soffice.run, null))).toBeNull();
    expect(soffice.run).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["exits non-zero", fakeSoffice(PDF, { status: 1, stderr: "boom", timedOut: false })],
    ["runs past the deadline, even with a PDF written", fakeSoffice(PDF, { status: null, stderr: "", timedOut: true })],
    ["runs past the deadline even when an exit status of 0 is reported", fakeSoffice(PDF, { status: 0, stderr: "", timedOut: true })],
    ["writes no PDF", fakeSoffice(null)],
    ["writes an empty PDF", fakeSoffice(Buffer.alloc(0))],
  ])("answers null with a warning when LibreOffice %s", async (_label, soffice) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await convertPptxToPdf(Buffer.from("x"), deps(soffice.run))).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("finds a real executable among real files, skipping a directory of the same name", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "find-lo-"));
    try {
      const shadow = path.join(root, "a", "soffice");
      const real = path.join(root, "b", "soffice");
      const { mkdirSync, chmodSync } = await import("node:fs");
      mkdirSync(shadow, { recursive: true });
      mkdirSync(path.dirname(real), { recursive: true });
      writeFileSync(real, "#!/bin/sh\n");
      chmodSync(real, 0o755);
      const soffice = fakeSoffice(PDF);
      await convertPptxToPdf(Buffer.from("x"), { candidates: () => [shadow, real], run: soffice.run });
      expect(soffice.seen[0]?.bin).toBe(real);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("convertPptxToPdf with a real converter that outlives its deadline", () => {
  it.skipIf(process.platform === "win32")("removes the working directory only once the converter is gone", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pidFile = path.join(mkdtempSync(path.join(os.tmpdir(), "outlive-")), "pid");
    // Ignores SIGTERM and keeps writing into the directory it was given, as a stuck soffice might.
    const script = `const dir = process.argv[process.argv.indexOf('--outdir') + 1]; require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); process.on('SIGTERM', () => {}); setInterval(() => require('fs').writeFileSync(require('path').join(dir, 'busy'), 'x'), 10);`;
    const seen: string[] = [];
    const result = await convertPptxToPdf(Buffer.from("x"), {
      candidates: () => ["/opt/lo/soffice"],
      probe: { isFile: () => true, isExecutable: () => true },
      run: (_bin, args) => {
        seen.push(outdirOf(args));
        return runBounded(process.execPath, ["-e", script, "--", ...args], 300);
      },
    });
    expect(result).toBeNull();
    const pid = Number(readFileSync(pidFile, "utf8"));
    expect(() => process.kill(pid, 0)).toThrow();
    expect(existsSync(seen[0] ?? "")).toBe(false);
    rmSync(path.dirname(pidFile), { recursive: true, force: true });
  });
});

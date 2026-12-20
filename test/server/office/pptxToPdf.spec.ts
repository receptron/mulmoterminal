// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { conversionArgs, convertPptxToPdf, findLibreOffice } from "../../../server/office/pptxToPdf";
import type { Captured } from "../../../server/infra/process/spawnCapture";

const PDF = Buffer.from("%PDF-1.7 slides");
const ok: Captured = { status: 0, stdout: "", stderr: "" };

// Stands in for soffice: reads its own arguments for the output directory and writes the PDF there.
const fakeSoffice = (output: Buffer | null, result: Captured = ok) => {
  const seen: { bin: string; args: string[]; input: Buffer | null }[] = [];
  const run = vi.fn(async (bin: string, args: string[]) => {
    const dir = args[args.indexOf("--outdir") + 1] ?? "";
    seen.push({ bin, args, input: readFileSync(path.join(dir, "input.pptx")) });
    if (output !== null) writeFileSync(path.join(dir, "input.pdf"), output);
    return result;
  });
  return { run, seen };
};

const deps = (run: ReturnType<typeof fakeSoffice>["run"], found: string | null = "/opt/lo/soffice") => ({
  candidates: () => ["/nowhere/soffice", "/opt/lo/soffice"],
  isExecutable: async (file: string) => file === found,
  run,
});

describe("findLibreOffice", () => {
  it("takes the first executable candidate", async () => {
    expect(await findLibreOffice(["/a", "/b", "/c"], async (file) => file !== "/a")).toBe("/b");
  });

  it("finds nothing among none, or none executable", async () => {
    expect(await findLibreOffice([], async () => true)).toBeNull();
    expect(await findLibreOffice(["/a"], async () => false)).toBeNull();
  });
});

describe("conversionArgs", () => {
  it("converts input.pptx to PDF into the same directory, headless, on a profile kept there", () => {
    const args = conversionArgs("/tmp/x");
    expect(args.slice(1)).toEqual(["--headless", "--convert-to", "pdf", "--outdir", "/tmp/x", "/tmp/x/input.pptx"]);
    const profile = args[0]?.replace("-env:UserInstallation=", "") ?? "";
    expect(fileURLToPath(profile)).toBe("/tmp/x/profile");
  });
});

describe("convertPptxToPdf", () => {
  it("hands LibreOffice the bytes and answers the PDF it wrote", async () => {
    const soffice = fakeSoffice(PDF);
    expect(await convertPptxToPdf(Buffer.from("pptx bytes"), deps(soffice.run))).toEqual(PDF);
    expect(soffice.seen[0]?.bin).toBe("/opt/lo/soffice");
    expect(soffice.seen[0]?.input?.toString()).toBe("pptx bytes");
  });

  it("removes its working directory afterwards, whatever the outcome", async () => {
    for (const soffice of [fakeSoffice(PDF), fakeSoffice(null), fakeSoffice(null, { status: 1, stdout: "", stderr: "boom" })]) {
      await convertPptxToPdf(Buffer.from("x"), deps(soffice.run));
      const dir = soffice.seen[0]?.args[soffice.seen[0].args.indexOf("--outdir") + 1] ?? "";
      expect(existsSync(dir)).toBe(false);
    }
  });

  it("answers null without running anything when LibreOffice is not installed", async () => {
    const soffice = fakeSoffice(PDF);
    expect(await convertPptxToPdf(Buffer.from("x"), deps(soffice.run, null))).toBeNull();
    expect(soffice.run).not.toHaveBeenCalled();
  });

  it("answers null when LibreOffice fails or writes no PDF", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await convertPptxToPdf(Buffer.from("x"), deps(fakeSoffice(PDF, { status: 1, stdout: "", stderr: "boom" }).run))).toBeNull();
    expect(await convertPptxToPdf(Buffer.from("x"), deps(fakeSoffice(null).run))).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

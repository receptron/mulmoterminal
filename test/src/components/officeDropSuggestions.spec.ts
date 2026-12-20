// What the office chat offers for a file put into the workspace, and where a chosen request goes.
import { describe, it, expect, vi, afterEach } from "vitest";
import { DROP_SUGGESTIONS, dropKind, dropSuggestions, withRequest, type DropKind } from "../../../src/components/officeDropSuggestions";
import { officeDropFailureKey, slidesLeftUnconverted, uploadOfficeAttachment } from "../../../src/components/officeAttachUpload";
import { ATTACHMENTS_ROUTE } from "../../../common/officeAttachment";
import { MAX_DROP_BYTES } from "../../../common/dropUpload";
import { officeEn } from "../../../src/i18n/office/en";
import { officeJa } from "../../../src/i18n/office/ja";
import { officeKo } from "../../../src/i18n/office/ko";
import { officeZhCN } from "../../../src/i18n/office/zh-CN";
import { officeZhTW } from "../../../src/i18n/office/zh-TW";

afterEach(() => vi.unstubAllGlobals());

describe("dropKind", () => {
  it.each<[string, DropKind]>([
    ["sales.xlsx", "spreadsheet"],
    ["old.xls", "spreadsheet"],
    ["export.csv", "spreadsheet"],
    ["export.tsv", "spreadsheet"],
    ["memo.docx", "document"],
    ["memo.doc", "document"],
    ["scan.pdf", "document"],
    ["notes.md", "document"],
    ["notes.txt", "document"],
    ["deck.pptx", "slides"],
    ["deck.ppt", "slides"],
    ["photo.png", "image"],
    ["photo.jpg", "image"],
    ["photo.jpeg", "image"],
    ["photo.heic", "image"],
    ["photo.webp", "image"],
  ])("%s is a %s", (name, kind) => expect(dropKind(name)).toBe(kind));

  it("ignores the case of the extension", () => {
    expect(dropKind("REPORT.XLSX")).toBe("spreadsheet");
    expect(dropKind("Deck.PpTx")).toBe("slides");
  });

  it("reads only the last suffix of a name with several dots", () => {
    expect(dropKind("2026.12.sales.csv")).toBe("spreadsheet");
    expect(dropKind("deck.pptx.zip")).toBe("other");
  });

  it.each(["README", "", ".csv", "archive.zip", "trailing.", "file.constructor", "file.__proto__", "file.toString"])("%j is something else", (name) =>
    expect(dropKind(name)).toBe("other"),
  );

  it("offers every kind's own buttons, and one for anything else", () => {
    expect(dropSuggestions("a.csv")).toEqual(["chart", "figures", "tidyTable"]);
    expect(dropSuggestions("a.docx")).toEqual(["summarise", "report", "actions"]);
    expect(dropSuggestions("a.pptx")).toEqual(["summariseSlides", "newDeck"]);
    expect(dropSuggestions("a.png")).toEqual(["describe", "toTable"]);
    expect(dropSuggestions("a.zip")).toEqual(["askAbout"]);
  });
});

describe("the suggestions' wording", () => {
  const locales = { en: officeEn, ja: officeJa, ko: officeKo, "zh-CN": officeZhCN, "zh-TW": officeZhTW };
  const every = Object.values(DROP_SUGGESTIONS).flat();

  it.each(Object.entries(locales))("%s has a title and a request naming the file for every button", (_, locale) => {
    every.forEach((key) => {
      expect(locale.officeDrop.suggest[key].title).not.toBe("");
      expect(locale.officeDrop.suggest[key].ask).toContain("{path}");
    });
  });

  it.each(Object.entries(locales))("%s says what LibreOffice would change for slides left as .pptx", (_, locale) => {
    expect(locale.officeDrop.slidesUnconverted).toContain("LibreOffice");
    expect(locale.officeDrop.slidesUnconverted).toContain(".pptx");
  });
});

describe("withRequest", () => {
  it("puts the request into an empty box as it is", () => {
    expect(withRequest("", "Summarise /w/a.md.")).toBe("Summarise /w/a.md.");
    expect(withRequest("  \n", "Summarise /w/a.md.")).toBe("Summarise /w/a.md.");
  });

  it("puts it after what the user typed, never over it", () => {
    expect(withRequest("Use the March figures.", "Make a chart.")).toBe("Use the March figures.\n\nMake a chart.");
    expect(withRequest("first line\n\n", "Make a chart.")).toBe("first line\n\nMake a chart.");
  });
});

describe("the office upload", () => {
  const file = (size = 3): File => new File(["x".repeat(size)], "売上 3月.xlsx", { type: "" });
  const stub = (impl: () => Promise<unknown>) => {
    const fetchMock = vi.fn(impl);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("sends the bytes raw to the attachments route, with the name encoded", async () => {
    const answer = {
      path: "data/attachments/2026/12/a.xlsx",
      originalPath: "data/attachments/2026/12/a.xlsx",
      absolutePath: "/w/data/attachments/2026/12/a.xlsx",
      mimeType: "application/octet-stream",
    };
    const fetchMock = stub(async () => ({ ok: true, status: 200, json: async () => answer }));
    const sent = file();
    expect(await uploadOfficeAttachment(sent)).toEqual({ ok: true, answer });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe(sent);
    expect(url).toBe(ATTACHMENTS_ROUTE);
    expect(init.headers).toEqual({ "content-type": "application/octet-stream", "x-drop-filename": encodeURIComponent("売上 3月.xlsx") });
  });

  it.each([
    ["no absolute path", { path: "data/a", originalPath: "data/a", mimeType: "x" }],
    ["no original path", { path: "data/a", absolutePath: "/w/data/a", mimeType: "x" }],
    ["an empty absolute path", { path: "data/a", originalPath: "data/a", absolutePath: "", mimeType: "x" }],
    ["no type", { path: "data/a", originalPath: "data/a", absolutePath: "/w/data/a" }],
    ["not an object", "ok"],
  ])("treats an answer with %s as not reached", async (_, body) => {
    stub(async () => ({ ok: true, status: 200, json: async () => body }));
    expect(await uploadOfficeAttachment(file())).toEqual({ ok: false, status: null });
  });

  it("says what the server refused with, and that a thrown fetch reached nothing", async () => {
    stub(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    expect(await uploadOfficeAttachment(file())).toEqual({ ok: false, status: 500 });
    stub(async () => Promise.reject(new Error("offline")));
    expect(await uploadOfficeAttachment(file())).toEqual({ ok: false, status: null });
  });

  it("refuses a file over the cap before sending anything", async () => {
    const fetchMock = stub(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    const big = file();
    Object.defineProperty(big, "size", { value: MAX_DROP_BYTES + 1 });
    expect(await uploadOfficeAttachment(big)).toEqual({ ok: false, status: 413 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a failure to what the user can do about it", () => {
    expect(officeDropFailureKey(413)).toBe("tooLarge");
    expect(officeDropFailureKey(null)).toBe("unreachable");
    expect(officeDropFailureKey(500)).toBe("failed");
    expect(officeDropFailureKey(400)).toBe("failed");
  });
});

describe("slidesLeftUnconverted", () => {
  const as = (path: string, originalPath: string) => ({ path, originalPath, absolutePath: `/w/${path}`, mimeType: "x" });

  it.each([
    ["a .pptx answered as itself", "deck.pptx", as("a/1.pptx", "a/1.pptx"), true],
    ["a .PPTX answered as itself", "DECK.PPTX", as("a/1.pptx", "a/1.pptx"), true],
    ["a .pptx answered with its PDF", "deck.pptx", as("a/1.pdf", "a/1.pptx"), false],
    ["a .ppt, which is never converted", "deck.ppt", as("a/1.ppt", "a/1.ppt"), false],
    ["a .docx", "notes.docx", as("a/1.docx", "a/1.docx"), false],
    ["a name only containing .pptx", "deck.pptx.zip", as("a/1.zip", "a/1.zip"), false],
  ])("%s -> %s", (_label, name, answer, expected) => {
    expect(slidesLeftUnconverted(name, answer)).toBe(expected);
  });
});

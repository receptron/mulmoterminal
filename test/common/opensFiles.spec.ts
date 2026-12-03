import { describe, it, expect } from "vitest";
import { fileExtension, opensFile, opensFilesArguments, opensFilesFrom, opensFilesProblem } from "../../common/opensFiles";

// An app's own declaration of the files it opens (#3838). Read on the server against the tool's
// parameters, and again in the page from what `/api/apps` hands back.

const PHOTO = { extensions: [".jpg", ".png"], pathArgument: "imagePath", arguments: { adjustments: {} } };
const PARAMETERS = { type: "object", properties: { imagePath: { type: "string" }, adjustments: { type: "object" } }, required: ["imagePath", "adjustments"] };

describe("opensFilesFrom", () => {
  it("reads a declaration, copying what it holds", () => {
    const read = opensFilesFrom(PHOTO);
    expect(read).toEqual(PHOTO);
    expect(read?.extensions).not.toBe(PHOTO.extensions);
    expect(read?.arguments).not.toBe(PHOTO.arguments);
  });

  it("takes a missing arguments as none", () => {
    expect(opensFilesFrom({ extensions: [".mp4"], pathArgument: "videoPath" })).toEqual({ extensions: [".mp4"], pathArgument: "videoPath", arguments: {} });
  });

  it.each([
    ["not an object", "x"],
    ["null", null],
    ["an array", [PHOTO]],
    ["no extensions", { pathArgument: "imagePath" }],
    ["an empty extension list", { ...PHOTO, extensions: [] }],
    ["an extension without its dot", { ...PHOTO, extensions: ["jpg"] }],
    ["an upper-case extension", { ...PHOTO, extensions: [".JPG"] }],
    ["a double extension", { ...PHOTO, extensions: [".tar.gz"] }],
    ["a bare dot", { ...PHOTO, extensions: ["."] }],
    ["a non-string extension", { ...PHOTO, extensions: [".jpg", 1] }],
    ["no pathArgument", { extensions: [".jpg"] }],
    ["an empty pathArgument", { ...PHOTO, pathArgument: "" }],
    ["a non-string pathArgument", { ...PHOTO, pathArgument: 3 }],
    ["arguments that are not an object", { ...PHOTO, arguments: [] }],
    ["arguments that are null", { ...PHOTO, arguments: null }],
    ["arguments that repeat the path argument", { ...PHOTO, arguments: { imagePath: "/x.jpg" } }],
  ])("refuses %s", (_name, value) => {
    expect(opensFilesFrom(value)).toBeNull();
  });

  // The server sends the arguments on in every /api/apps and /api/tools answer, where a value JSON
  // cannot carry would fail the whole response rather than this one declaration.
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const deepCycle: Record<string, unknown> = { list: [] };
  const list: unknown[] = [deepCycle];
  deepCycle.list = list;
  it.each([
    ["a BigInt", { n: 1n }],
    ["a function", { f: () => 1 }],
    ["a symbol", { s: Symbol("x") }],
    ["undefined", { u: undefined }],
    ["NaN", { n: Number.NaN }],
    ["Infinity", { n: Number.POSITIVE_INFINITY }],
    ["a Date", { d: new Date(0) }],
    ["a Map", { m: new Map() }],
    ["a cycle", cyclic],
    ["a cycle through an array", { nested: deepCycle }],
    ["a BigInt deep inside", { a: [{ b: [1, 2n] }] }],
  ])("refuses fixed arguments holding %s", (_name, fixed) => {
    expect(opensFilesFrom({ ...PHOTO, arguments: fixed })).toBeNull();
  });

  it("takes fixed arguments JSON carries, including a value used twice", () => {
    const shared = { level: 1 };
    const fixed = { adjustments: { exposure: 0.5, tags: ["a", null, true] }, left: shared, right: shared };
    expect(opensFilesFrom({ ...PHOTO, arguments: fixed })?.arguments).toEqual(fixed);
  });
});

describe("opensFilesProblem", () => {
  it("accepts a declaration whose arguments the tool takes", () => {
    expect(opensFilesProblem(PHOTO, PARAMETERS)).toBeNull();
  });

  it("names the arguments the tool does not take", () => {
    expect(opensFilesProblem({ ...PHOTO, pathArgument: "photoPath" }, PARAMETERS)).toMatch(/photoPath$/);
    expect(opensFilesProblem({ ...PHOTO, arguments: { adjustments: {}, strength: 1 } }, PARAMETERS)).toMatch(/strength$/);
  });

  // What the menu sends is the declaration's arguments and the path, nothing else: so the path has to be a
  // string the tool takes, and everything the tool requires has to be among them.
  it("refuses a path argument the tool does not take as a string", () => {
    const numeric = { ...PARAMETERS, properties: { ...PARAMETERS.properties, imagePath: { type: "number" } } };
    expect(opensFilesProblem(PHOTO, numeric)).toMatch(/imagePath, which the tool does not take as a string$/);
    const untyped = { ...PARAMETERS, properties: { ...PARAMETERS.properties, imagePath: {} } };
    expect(opensFilesProblem(PHOTO, untyped)).toMatch(/as a string$/);
  });

  it("names the required arguments the declaration leaves out", () => {
    expect(opensFilesProblem({ ...PHOTO, arguments: {} }, PARAMETERS)).toMatch(/requires: adjustments$/);
  });

  it("does not count the path, or a required name that is not text, as left out", () => {
    expect(opensFilesProblem(PHOTO, { ...PARAMETERS, required: ["imagePath", "adjustments", 3] })).toBeNull();
    expect(opensFilesProblem({ ...PHOTO, arguments: {} }, { ...PARAMETERS, required: ["imagePath"] })).toBeNull();
    expect(opensFilesProblem({ ...PHOTO, arguments: {} }, { ...PARAMETERS, required: "adjustments" })).toBeNull();
  });

  it("treats a tool with no parameters as taking none", () => {
    expect(opensFilesProblem(PHOTO, undefined)).toMatch(/imagePath, adjustments$/);
    expect(opensFilesProblem(PHOTO, { type: "object" })).toMatch(/imagePath, adjustments$/);
  });

  it("does not take a name from the object prototype as a parameter", () => {
    expect(opensFilesProblem({ ...PHOTO, pathArgument: "constructor", arguments: {} }, PARAMETERS)).toMatch(/constructor$/);
  });

  it("says why a malformed declaration is unusable", () => {
    expect(opensFilesProblem({ extensions: "jpg" }, PARAMETERS)).toMatch(/needs extensions/);
  });
});

describe("fileExtension", () => {
  it.each([
    ["/a/b/photo.JPG", ".jpg"],
    ["photo.jpeg", ".jpeg"],
    ["/a/archive.tar.gz", ".gz"],
    ["C:\\pics\\shot.png", ".png"],
    ["/a/b.d/README", null],
    ["/a/.env", null],
    ["/a/name.", "."],
    ["", null],
  ])("%s -> %s", (filePath, expected) => {
    expect(fileExtension(filePath)).toBe(expected);
  });
});

describe("opensFile", () => {
  const photo = opensFilesFrom(PHOTO);
  if (photo === null) throw new Error("the fixture is a valid declaration");

  it("matches a declared extension whatever its case", () => {
    expect(opensFile(photo, "/p/a.jpg")).toBe(true);
    expect(opensFile(photo, "/p/A.PNG")).toBe(true);
  });

  it("does not match another extension, a name without one, or a folder named like a photo", () => {
    expect(opensFile(photo, "/p/a.gif")).toBe(false);
    expect(opensFile(photo, "/p/jpg")).toBe(false);
    expect(opensFile(photo, "/p/.jpg")).toBe(false);
    expect(opensFile(photo, "/p/name.")).toBe(false);
  });
});

describe("opensFilesArguments", () => {
  it("puts the path in its argument beside the fixed ones", () => {
    const photo = opensFilesFrom(PHOTO);
    if (photo === null) throw new Error("the fixture is a valid declaration");
    expect(opensFilesArguments(photo, "/p/a.jpg")).toEqual({ adjustments: {}, imagePath: "/p/a.jpg" });
  });
});

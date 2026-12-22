// @vitest-environment node
// Which lines a diff took out for good (#4214): moved, recommented and import lines are none.
import { describe, expect, it } from "vitest";
import { replacedLines } from "../../../server/skills/mulmoterminal-repo-report/repairs.mjs";
import { seededRandom } from "../../helpers/seededRandom";

describe("the lines a diff replaced", () => {
  const file = (patch: string, over = {}) => ({ filename: "src/a.ts", changes: 1, patch, ...over });
  const texts = (...patches: string[]): string[][] | undefined =>
    replacedLines(patches.map((patch) => file(patch)))?.map((entry) => entry.lines.map(({ text }) => text));

  it("have their number in the old file, over several hunks", () => {
    const patch = [
      ...["@@ -3,3 +3,3 @@ function a() {", " keep one", "-old two", "+new two", " keep three"],
      ...["@@ -40,2 +40,1 @@", "-old forty", " keep", "\\ No newline at end of file"],
    ].join("\n");
    expect(replacedLines([file(patch)])).toEqual([
      {
        path: "src/a.ts",
        lines: [
          { at: 4, text: "old two" },
          { at: 40, text: "old forty" },
        ],
      },
    ]);
  });

  it("belong to the old path of a renamed file", () => {
    expect(replacedLines([file("@@ -1 +1 @@\n-old one\n+new one", { previous_filename: "src/before.ts" })])).toMatchObject([{ path: "src/before.ts" }]);
  });

  it("leave out what is moved, indented anew, a comment, an import or only brackets", () => {
    const patch = ["@@ -1,9 +1,9 @@", "-  return moved;", "-// why", "- * more", '-import { a } from "a";', '-} from "b";', "-});", "-return gone;"].join("\n");
    expect(texts(patch, "@@ -1 +1 @@\n+    return moved;")).toEqual([["return gone;"]]);
    // One of two copies went. Which one is not known, so neither names a writer.
    expect(texts("@@ -1,2 +1,1 @@\n-return twice;\n-return twice;\n+return twice;")).toEqual([]);
    expect(texts("@@ -1,3 +1,0 @@\n-useValue();\n-- counter;\n-値を返す")).toEqual([["useValue();", "- counter;", "値を返す"]]);
    expect(texts("@@ -1 +1 @@\n+return added;")).toEqual([]);
  });

  it("find a moved line in its own file before another one, in either order", () => {
    const files = [
      file("@@ -1 +1 @@\n-return null;", { filename: "src/a.ts" }),
      file("@@ -1,2 +1,2 @@\n-return null;\n-throw error;\n+return null;\n+throw error;", { filename: "src/b.ts" }),
    ];
    const deleted = [{ path: "src/a.ts", lines: [{ at: 1, text: "return null;" }] }];
    expect([replacedLines(files), replacedLines(files.toReversed())]).toEqual([deleted, deleted]);
  });

  it("count every copy as moved when fewer of them come back in another file, in any order", () => {
    const removed = (name: string) => file("@@ -1,2 +1,1 @@\n-return null;\n-throw error;\n+throw other;", { filename: `src/${name}.ts` });
    const files = [removed("a"), removed("b"), file("@@ -0,0 +1 @@\n+return null;", { filename: "src/c.ts" })];
    const left = (order: number[]) => replacedLines(order.flatMap((index) => files[index] ?? []))?.toSorted((x, y) => x.path.localeCompare(y.path));
    const changed = ["src/a.ts", "src/b.ts"].map((path) => ({ path, lines: [{ at: 2, text: "throw error;" }] }));
    [[0, 1, 2], [1, 0, 2], [2, 1, 0], [1, 2, 0]].forEach((order) => expect(left(order)).toEqual(changed)); // prettier-ignore
  });

  it("find a line that lost only its comment where it is, not where a copy of it was deleted", () => {
    const deletes = "@@ -10,3 +10,2 @@\n one {\n-return null;\n }";
    const recomments = "@@ -20,3 +20,3 @@\n two {\n-return null; // old\n+return null; // new\n }";
    const at = (patch: string) => replacedLines([file(patch)])?.flatMap(({ lines: found }) => found.map((one) => one.at));
    expect(at(`${deletes}\n${recomments}`)).toEqual([11]);
    expect(at(`${recomments.replace("-20,3 +20,3", "-1,3 +1,3")}\n${deletes}`)).toEqual([11]);
    // In one hunk too, with a single unchanged line between the two edits.
    expect(at("@@ -1,3 +1,2 @@\n-return null;\n keep\n-return null; // old\n+return null; // new")).toEqual([1]);
    expect(at("@@ -1,3 +1,2 @@\n-return null; // old\n+return null; // new\n keep\n-return null;")).toEqual([3]);
  });

  it("are the same whatever order the edits come in, for generated changes", () => {
    const random = seededRandom(42142);
    const texts = ["return null;", "throw error;", "return ok; // a", "return ok; // b"];
    const picked = (mark: string): string[] => Array.from({ length: random.below(3) }, () => `${mark}${random.pick(texts)}`);
    const found = (files: Parameters<typeof replacedLines>[0]): string[] =>
      (replacedLines(files) ?? []).flatMap(({ path, lines: left }) => left.map(({ at, text }) => `${path}:${String(at)} ${text}`)).sort();
    const editAt = (start: number): string => [`@@ -${String(start)},9 +${String(start)},9 @@`, ...picked("-"), ...picked("+")].join("\n");
    const changeOf = (name: string) => ({ name, edits: [10, 20, 30].map(editAt) });
    const fileOf = ({ name, edits }: ReturnType<typeof changeOf>) => file(edits.join("\n"), { filename: `src/${name}.ts` });
    let kept = 0;
    Array.from({ length: 500 }, () => {
      const changes = ["a", "b", "c"].map(changeOf);
      const backwards = changes.map(({ name, edits }) => ({ name, edits: edits.toReversed() })).toReversed();
      const forward = found(changes.map(fileOf));
      expect(found(backwards.map(fileOf))).toEqual(forward);
      kept += forward.length;
    });
    expect(kept).toBeGreaterThan(500);
  });

  it("take a line that was added once more than it was deleted for one that moved there", () => {
    const files = [
      file("@@ -1 +0,0 @@\n-return null;", { filename: "src/a.ts" }),
      file("@@ -1 +1,2 @@\n-return null;\n+return null;\n+return null;", { filename: "src/b.ts" }),
    ];
    expect([replacedLines(files), replacedLines(files.toReversed())]).toEqual([[], []]);
  });

  it("leave out a line too short to be told from others", () => {
    expect(texts("@@ -1,3 +1,2 @@\n-i++;\n-x = 0;\n-x10 = 0;\n+x = 1;")).toEqual([["x10 = 0;"]]);
  });

  it("know a comment or import over several lines, as far as the diff shows it", () => {
    const old = (...lines: string[]): string => ["@@ -1,9 +1,1 @@", ...lines.map((text) => (text.startsWith(" ") ? text : `-${text}`))].join("\n");
    const only = (path: string, ...lines: string[]) =>
      replacedLines([file(old(...lines), { filename: path })])?.flatMap((entry) => entry.lines.map(({ text }) => text));
    expect(only("a.ts", "import {", "parseConfig,", '} from "./x";', "/* why", "explanation here", "*/", "#enabled = false;")).toEqual(["#enabled = false;"]);
    expect(only("a.ts", " import type {", "Config,", "useConfig();")).toEqual([]);
    expect(only("a.ts", "useConfig();", "Config,", "type Other,", '} from "./x";', "after();")).toEqual(["useConfig();", "after();"]);
    expect(only("a.ts", "charge(order);", " const amount = price; /* in cents", "before taxes */", "return ok;")).toEqual(["charge(order);", "return ok;"]);
    expect(only("a.ts", "charge(order);", " const word = /\\w*/", 'glob("src/*");', "return ok;")).toEqual(["charge(order);", 'glob("src/*");', "return ok;"]);
    expect(only("a.py", "from x import (", "    name,", ")", "# why", "run_it()")).toEqual(["run_it()"]);
    expect(only("a.go", "import (", '"fmt"', ")", "run()")).toEqual(["run()"]);
    expect(only("a.rs", "use std::{", "io::Read,", "};", "run();")).toEqual(["run();"]);
    expect(only("a.sql", "-- why", "select one")).toEqual(["select one"]);
  });

  it("do not take a line that was commented out for one that moved", () => {
    const body = "@@ -1,3 +1,5 @@\n-  charge(order);\n+  /* Disabled for now\n+    charge(order);\n+  */\n-  return ok;\n+  return pending;\n }";
    expect(texts(body)).toEqual([["charge(order);", "return ok;"]]);
    expect(texts("@@ -1 +0,0 @@\n-charge(order);", "@@ -1 +1,3 @@\n+/* off\n+charge(order);\n+*/")).toEqual([["charge(order);"]]);
  });

  it("compare the code of a line without the comment behind it", () => {
    const changed = (path: string, before: string, after: string) =>
      replacedLines([file(`@@ -1 +1 @@\n-${before}\n+${after}`, { filename: path })])?.flatMap((entry) => entry.lines.map(({ text }) => text));
    const count = "const count = items.length;";
    expect(changed("a.ts", `${count} // all`, `${count} // visible only`)).toEqual([]);
    expect(changed("a.ts", `${count} /* all */`, count)).toEqual([]);
    expect(changed("a.ts", count, `${count} /* all of`)).toEqual([]);
    expect(changed("a.py", "count = len(items)  # all", "count = len(items)")).toEqual([]);
    expect(changed("a.ts", `${count} // all`, "const count = items.size; // all")).toEqual([`${count} // all`]);
    expect(changed("a.ts", 'say("one // two");', 'say("one // three");')).toEqual(['say("one // two");']);
    expect(changed("a.ts", "run(/* id */ first);", "run( /* id */ second);")).toEqual(["run(/* id */ first);"]);
    expect(changed("a.ts", "run( /* id */ first);", "run( /* id */ second);")).toEqual(["run( /* id */ first);"]);
    expect(changed("a.ts", "resume: string | null; // the session's `id`", 'resume: string | null; // it\'s "gone"')).toEqual([]);
    expect(changed("a.ts", "}); // end handler", "});")).toEqual([]);
    expect(changed("a.sql", "select value -- old", "select value -- new")).toEqual([]);
    expect(changed("a.sh", 'say "$#" # old', 'say "$#" # new')).toEqual([]);
    expect(changed("a.css", "color: red; /* old */", "color: red; /* new */")).toEqual([]);
    expect(changed("a.ts", 'get("http://one");', 'get("http://two");')).toEqual(['get("http://one");']);
    expect(changed("a.css", "src: url(http://one);", "src: url(http://two);")).toEqual(["src: url(http://one);"]);
    expect(changed("a.yml", "url: http://one", "url: http://two")).toEqual(["url: http://one"]);
    expect(changed("a.ts", "const at = /\\/\\//; // old", "const at = /\\/\\/x/; // old")).toEqual(["const at = /\\/\\//; // old"]);
    expect(changed("a.py", "half = total // 2", "half = total // 3")).toEqual(["half = total // 2"]);
  });

  it("see a changed comment as no change and a changed string as one, for generated lines", () => {
    const random = seededRandom(42141);
    const languages = [["a.ts", "//"], ["a.py", "#"], ["a.sql", "--"]] as const; // prettier-ignore
    const strings = ['"a // b # c -- d"', "'/* x'", '"it\'s"', '"\\" // x"'];
    const words = ["alpha", "beta(1)", "+", "gamma[2]"];
    const wordsOf = (): string => Array.from({ length: 4 }, () => random.pick(words)).join(" ");
    Array.from({ length: 500 }, () => {
      const [path, mark] = random.pick(languages);
      const line = (string: string, comment: string): string => `delta ${string} ${tail} ${mark} ${comment}`;
      const tail = wordsOf();
      const string = random.pick(strings);
      const edited = (before: string, after: string) => replacedLines([file(`@@ -1 +1 @@\n-${before}\n+${after}`, { filename: path })]);
      expect(edited(line(string, `it's "old`), line(string, `\`new ${wordsOf()}`))).toEqual([]);
      expect(edited(line(string, "same"), line(`${string}.x`, "same"))).toHaveLength(1);
    });
  });

  it("keep code that only looks like a comment or an import", () => {
    const code = [
      "#field = 1;",
      "--counter;",
      "export const a = {",
      "export class Foo {",
      "export function run() {",
      'import("./x");',
      "use(thing);",
      "using (var x = y) {",
      'run("ls /*.log");',
      "after();",
    ];
    expect(texts(["@@ -1,10 +1,0 @@", ...code.map((text) => `-${text}`)].join("\n"))).toEqual([code]);
  });

  it("are unknown when GitHub left out a diff, but not for a file that was only renamed", () => {
    const known = file("@@ -1 +1 @@\n-old one\n+new one");
    expect(replacedLines([known, { filename: "src/big.ts", changes: 9000 }])).toBeNull();
    expect(replacedLines([known, { filename: "src/b.ts", previous_filename: "src/c.ts", changes: 0 }])).toHaveLength(1);
  });

  it("are where they were in the old file, for generated diffs", () => {
    const random = seededRandom(4214);
    let removedInAll = 0;
    Array.from({ length: 300 }, () => {
      const from = 1 + random.below(50);
      const old = Array.from({ length: 1 + random.below(30) }, (_, index) => ({
        at: from + index,
        text: `old ${String(index)}`,
        isGone: random.fraction() < 0.3,
      }));
      const body = old.flatMap(({ text, isGone }) => [...(random.fraction() < 0.2 ? [`+new ${text}`] : []), `${isGone ? "-" : " "}${text}`]);
      const gone = old.filter(({ isGone }) => isGone).map(({ at, text }) => ({ at, text }));
      const found = replacedLines([file([`@@ -${String(from)},9 +1,9 @@`, ...body].join("\n"))]);
      expect(found?.flatMap((entry) => entry.lines)).toEqual(gone);
      removedInAll += gone.length;
    });
    expect(removedInAll).toBeGreaterThan(500);
  });
});

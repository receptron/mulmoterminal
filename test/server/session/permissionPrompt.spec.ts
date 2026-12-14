// @vitest-environment node
// A permission dialog answered from the phone (#4027). The screens below are the ones claude 2.1.346
// drew; the property worth pinning is that a screen which does not END in such a dialog yields no
// key at all, so nothing is typed into whatever replaced it.
import { describe, it, expect } from "vitest";
import { openPermissionOf, permissionKeyFor, permissionSummaryOf, type PermissionAsk } from "../../../server/session/permissionPrompt";
import type { RecordedCall } from "../../../common/askQuestion";

const BASH_DIALOG = [
  "⏺ Creating an empty file named made_by_claude.txt",
  "  ⎿  $ touch made_by_claude.txt",
  "────────────────────────────────────────",
  " Bash command",
  " Create an empty file named made_by_claude.txt",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " touch made_by_claude.txt",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and always allow access to /private/tmp/claude-501/s/883993100090/scratchpad/permrepro from this",
  "      project",
  "   3. Yes, and switch to auto mode · auto mode handles these prompts for you",
  "   4. No",
  "",
  " tab to amend · ctrl+x r to report unwanted prompt · esc to cancel",
].join("\n");

const EDIT_DIALOG = [
  " Do you want to make this edit to app.ts?",
  " ❯ 1. Yes",
  "   2. Yes, allow all edits during this session (shift+tab)",
  "   3. No, and tell Claude what to do differently (esc)",
  "",
].join("\n");

describe("permissionKeyFor", () => {
  it("presses 1 for Yes and the No row's own digit for No", () => {
    expect(permissionKeyFor(BASH_DIALOG, true)).toBe("1");
    expect(permissionKeyFor(BASH_DIALOG, false)).toBe("4");
    expect(permissionKeyFor(EDIT_DIALOG, true)).toBe("1");
    expect(permissionKeyFor(EDIT_DIALOG, false)).toBe("3");
  });

  // The path row on one line, and its ending wrapped by whole words: each is the dialog.
  it("reads the path row whole, unwrapped or with its ending carried to the next line", () => {
    const row = "   2. Yes, and always allow access to /tmp/x";
    const screens = [
      [" ❯ 1. Yes", `${row} from this project`, "   3. No"],
      [" ❯ 1. Yes", `${row} from`, "      this project", "   3. No"],
      [" ❯ 1. Yes", row, "      from this project", "   3. No"],
    ];
    expect(screens.map((lines) => permissionKeyFor(lines.join("\n"), false))).toEqual(["3", "3", "3"]);
  });

  // What the screen looks like after a denial or an Esc: the hook says nothing, so this is the guard.
  it("presses nothing once the dialog has gone", () => {
    const after = [" ⎿  Interrupted · What should Claude do instead?", "────", "❯ ", "────", "  ⏸ manual mode on"].join("\n");
    expect(permissionKeyFor(after, true)).toBeNull();
    expect(permissionKeyFor("", false)).toBeNull();
  });

  it("presses nothing for a dialog that has been scrolled past", () => {
    const scrolled = [BASH_DIALOG, "⏺ Done.", "", "more output", "", "and more", "", "❯ "].join("\n");
    expect(permissionKeyFor(scrolled, true)).toBeNull();
  });

  it("presses nothing for menus that are not Yes / … / No", () => {
    const ask = [" Pick a colour", " ❯ 1. Red", "   2. Blue", "   3. Type something.", ""].join("\n");
    const noCaret = [" Do you want to proceed?", "   1. Yes", "   2. No", ""].join("\n");
    const twoNos = [" ❯ 1. Yes", "   2. No", "   3. No, and tell Claude", ""].join("\n");
    const notFromOne = [" ❯ 2. Yes", "   3. No", ""].join("\n");
    expect(permissionKeyFor(ask, true)).toBeNull();
    expect(permissionKeyFor(noCaret, true)).toBeNull();
    expect(permissionKeyFor(twoNos, false)).toBeNull();
    expect(permissionKeyFor(notFromOne, true)).toBeNull();
  });

  // Each of these got a digit from the first parser (review of #4029): a fresh prompt under an old
  // menu, rows out of order or not ending in the denial, a "No…" that is not the denial, two carets.
  it("presses nothing for a screen that does not END in one live Yes … No menu", () => {
    const screens = [
      "❯ 1. Yes\n2. No\n❯ ",
      "❯ 1. Yes\n2. No\n3. Other",
      "❯ 1. Yes\n4. Other\n2. No",
      "❯ 1. Yes\n2. No restrictions",
      "❯ 1. Yes\n❯ 2. No",
      "❯ 1. Yes\n2. No\nsome output that followed",
      "❯ 1. Yes\n\n\n\n2. No",
      // Round 2: output under the menu that mentions esc, and output between its rows.
      "❯ 1. Yes\n2. No\n✻ Thinking… (esc to interrupt)",
      "❯ 1. Yes\n2. No\n⏺ Esc pressed. Continuing.",
      "❯ 1. Yes\n⏺ Done.\n2. No",
      " ❯ 1. Yes\n   2. Yes, and always allow\nprinted output\n   3. No",
      // Round 3: a later prompt's hint, an unmeasured middle row with output wrapped under it, a
      // repeated hint, a "No, …" that is not the denial.
      "❯ 1. Yes\n2. No\n❯ Search · esc to cancel",
      "❯ 1. Yes\n2. OK\n   ⏺ Done.\n3. No",
      "❯ 1. Yes\n2. No\nEsc to cancel\nEsc to cancel",
      "❯ 1. Yes\n2. No, tests passed.",
      // Round 4: a caret after the denial, a hint with something inside it, output under a fixed row.
      " ❯ 1. Yes\n   2. No, and tell Claude what to do differently (esc)❯ ",
      " ❯ 1. Yes\n   2. No\n tab to amend ❯ Search · esc to cancel",
      " ❯ 1. Yes\n   2. Yes, allow all edits during this session (shift+tab)\n      ⏺ Done.\n   3. No",
      // A hint line that is not one of the measured ones, with nothing else wrong.
      " ❯ 1. Yes\n   2. No\n Search · esc to cancel",
      // A second caret anywhere in the menu, even inside a label.
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/›x from this project\n   3. No",
      // Round 5: output between a path row and its ending, output under a complete path row, a
      // two-digit row read as a wrap.
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x\n⏺ Done.\n      from this project\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x from this project\n⏺ Removed files from this project\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x\n  10. Other\n      from this project\n   3. No",
      // One defect each: a complete path row given its ending again; indented output that merely
      // ends like the row; the ending followed by output; an unindented ending.
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x from this project\n      from this project\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x\n      rm -rf from this project\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x\n      from this project\n      ⏺ Done.\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x from this\nproject\n   3. No",
      // Round 6: output after a complete path row with the ending again on the next line; output after
      // the ending on the row itself; a blank path; rows out of the dialog's columns.
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x from this project ⏺ Done.\n      from this project\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x from this project ⏺ Removed files from this project\n   3. No",
      " ❯ 1. Yes\n   2. Yes, and always allow access to   from this project\n   3. No",
      "⏺ Example output:\n❯1. Yes\n                       2. No",
      " ❯ 1. Yes\n    2. No",
      // The ending wrapped one column off the label.
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x\n       from this project\n   3. No",
      // A path row whose wrap is not its own ending.
      " ❯ 1. Yes\n   2. Yes, and always allow access to /tmp/x from this\n      ⏺ Done.\n   3. No",
      // An ASCII caret was never measured, so it is not one.
      " > 1. Yes\n   2. No",
    ];
    screens.forEach((screen) => {
      expect(permissionKeyFor(screen, true), screen).toBeNull();
      expect(permissionKeyFor(screen, false), screen).toBeNull();
    });
  });

  it("does not read a 'Not…' row as No", () => {
    const menu = [" ❯ 1. Yes", "   2. Not now", ""].join("\n");
    expect(permissionKeyFor(menu, false)).toBeNull();
  });
});

const ASK: PermissionAsk = { toolName: "Bash", toolInput: { command: "touch x", description: "make x" } };
const call = (status: string, toolInput: unknown = { command: "touch x", description: "make x" }, toolName = "Bash"): RecordedCall => ({
  toolUseId: "toolu_1",
  toolName,
  toolInput,
  status,
});

describe("openPermissionOf", () => {
  it("names the running call the ask is about", () => {
    expect(openPermissionOf([call("running")], ASK, "s1")).toEqual({ sessionId: "s1", toolUseId: "toolu_1", toolName: "Bash", summary: "touch x" });
  });

  it("offers nothing without an ask, or when the last call is not the one asked about", () => {
    expect(openPermissionOf([call("running")], undefined, "s1")).toBeNull();
    expect(openPermissionOf([call("completed")], ASK, "s1")).toBeNull();
    expect(openPermissionOf([call("running", { command: "rm -rf x" })], ASK, "s1")).toBeNull();
    expect(openPermissionOf([call("running", ASK.toolInput, "Write")], ASK, "s1")).toBeNull();
    expect(openPermissionOf([call("running"), { ...call("running"), toolUseId: "toolu_2", toolName: "Read" }], ASK, "s1")).toBeNull();
    expect(openPermissionOf([], ASK, "s1")).toBeNull();
    expect(openPermissionOf([{ ...call("running"), toolUseId: undefined }], ASK, "s1")).toBeNull();
  });
});

describe("permissionSummaryOf", () => {
  it("takes the field that says what the call touches", () => {
    expect(permissionSummaryOf({ command: "ls", description: "list" })).toBe("ls");
    expect(permissionSummaryOf({ file_path: "/a/b.ts", old_string: "x" })).toBe("/a/b.ts");
    expect(permissionSummaryOf({ url: "https://example.com", prompt: "read" })).toBe("https://example.com");
  });

  it("is empty for anything else, and capped", () => {
    expect(permissionSummaryOf(null)).toBe("");
    expect(permissionSummaryOf("ls")).toBe("");
    expect(permissionSummaryOf({ command: 3 })).toBe("");
    expect(permissionSummaryOf({ command: "" })).toBe("");
    expect(permissionSummaryOf({ command: "x".repeat(1000) }).length).toBeLessThan(1000);
  });

  // A cut preview must not read as the whole command: an approval card showing `echo …` while the
  // call goes on to `&& deploy` would be approving something the phone never showed.
  it("marks a cut, and only a cut", () => {
    const whole = "a".repeat(300);
    expect(permissionSummaryOf({ command: whole })).toBe(whole);
    const cut = permissionSummaryOf({ command: whole + "b" });
    expect(cut.endsWith("…")).toBe(true);
    expect(cut).toHaveLength(300);
    const long = "echo " + "a".repeat(295);
    expect(permissionSummaryOf({ command: long + " && deploy" })).not.toBe(permissionSummaryOf({ command: long }));
  });

  it("keeps line breaks, which the phone draws as they are", () => {
    expect(permissionSummaryOf({ command: "echo first\necho second" })).toBe("echo first\necho second");
  });
});

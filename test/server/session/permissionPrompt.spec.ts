// @vitest-environment node
// A permission dialog answered from the phone (#4027). The screens below are the ones claude 2.1.346
// drew; the property worth pinning is that a screen which does not END in such a dialog yields no
// key at all, so nothing is typed into whatever replaced it.
import { describe, it, expect } from "vitest";
import { askOutlivedBy, openPermissionOf, permissionKeyFor, permissionSummaryOf, type PermissionAsk } from "../../../server/session/permissionPrompt";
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

// The bash dialog's command block and question, as in BASH_DIALOG.
const PROCEED =
  " Bash command\n Create an empty file named made_by_claude.txt\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n touch made_by_claude.txt\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n Do you want to proceed?";

const EDIT_DIALOG = [
  " Do you want to make this edit to app.ts?",
  " ❯ 1. Yes",
  "   2. Yes, allow all edits during this session (shift+tab)",
  "   3. No, and tell Claude what to do differently (esc)",
  "",
].join("\n");

const BASH_ASK: PermissionAsk = {
  toolName: "Bash",
  toolInput: { command: "touch made_by_claude.txt", description: "Create an empty file named made_by_claude.txt" },
};
const EDIT_ASK: PermissionAsk = { toolName: "Edit", toolInput: { file_path: "/repo/src/app.ts", old_string: "a", new_string: "b" } };
const keyFor = (screen: string, allow: boolean, ask: PermissionAsk = BASH_ASK): string | null => permissionKeyFor(screen, allow, ask);

describe("permissionKeyFor", () => {
  it("presses 1 for Yes and the No row's own digit for No", () => {
    expect(keyFor(BASH_DIALOG, true)).toBe("1");
    expect(keyFor(BASH_DIALOG, false)).toBe("4");
    expect(keyFor(EDIT_DIALOG, true, EDIT_ASK)).toBe("1");
    expect(keyFor(EDIT_DIALOG, false, EDIT_ASK)).toBe("3");
  });

  // The path row on one line, and its ending wrapped by whole words: each is the dialog.
  it("reads the path row whole, unwrapped or with its ending carried to the next line", () => {
    const row = "   2. Yes, and always allow access to /tmp/x";
    const screens = [
      [PROCEED, " ❯ 1. Yes", `${row} from this project`, "   3. No"],
      [PROCEED, " ❯ 1. Yes", `${row} from`, "      this project", "   3. No"],
      [PROCEED, " ❯ 1. Yes", row, "      from this project", "   3. No"],
    ];
    expect(screens.map((lines) => keyFor(lines.join("\n"), false))).toEqual(["3", "3", "3"]);
  });

  // What the screen looks like after a denial or an Esc: the hook says nothing, so this is the guard.
  it("presses nothing once the dialog has gone", () => {
    const after = [" ⎿  Interrupted · What should Claude do instead?", "────", "❯ ", "────", "  ⏸ manual mode on"].join("\n");
    expect(keyFor(after, true)).toBeNull();
    expect(keyFor("", false)).toBeNull();
  });

  it("presses nothing for a dialog that has been scrolled past", () => {
    const scrolled = [BASH_DIALOG, "⏺ Done.", "", "more output", "", "and more", "", "❯ "].join("\n");
    expect(keyFor(scrolled, true)).toBeNull();
  });

  it("presses nothing for menus that are not Yes / … / No", () => {
    const ask = [" Pick a colour", " ❯ 1. Red", "   2. Blue", "   3. Type something.", ""].join("\n");
    const noCaret = [PROCEED, "   1. Yes", "   2. No", ""].join("\n");
    const twoNos = [PROCEED, " ❯ 1. Yes", "   2. No", "   3. No", ""].join("\n");
    const notFromOne = [PROCEED, " ❯ 2. Yes", "   3. No", ""].join("\n");
    expect(keyFor(ask, true)).toBeNull();
    expect(keyFor(noCaret, true)).toBeNull();
    expect(keyFor(twoNos, false)).toBeNull();
    expect(keyFor(notFromOne, true)).toBeNull();
  });

  // Every negative below is a VALID menu with ONE thing changed, so each pins the check it names
  // rather than failing early on another. Collected from the review rounds of #4029.
  const HEADER = PROCEED;
  const YES = " ❯ 1. Yes";
  const NO2 = "   2. No";
  const NO3 = "   3. No";
  const PATH = "   2. Yes, and always allow access to /tmp/x";
  // The bash dialog's fixed middle row (the edit dialog's is not offered on a bash screen).
  const AUTO_MODE = "Yes, and switch to auto mode · auto mode handles these prompts for you";
  const HINT = " esc to cancel";

  it("presses the digits for each base the negatives start from", () => {
    const bases = [
      [HEADER, YES, NO2],
      [HEADER, YES, NO2, "", HINT],
      [HEADER, YES, `${PATH} from this project`, NO3],
      [HEADER, YES, `${PATH} from this`, "      project", NO3],
      [HEADER, YES, `   2. ${AUTO_MODE}`, NO3],
    ];
    expect(bases.map((lines) => [keyFor(lines.join("\n"), true), keyFor(lines.join("\n"), false)])).toEqual([
      ["1", "2"],
      ["1", "2"],
      ["1", "3"],
      ["1", "3"],
      ["1", "3"],
    ]);
  });

  it.each([
    // What is above the menu: no question line, or output in its place.
    ["no question line", [YES, NO2]],
    ["output where the question goes", ["⏺ Example output:", YES, NO2]],
    // What is under it.
    ["a fresh prompt", [HEADER, YES, NO2, "❯ "]],
    ["output that followed", [HEADER, YES, NO2, "some output that followed"]],
    ["output mentioning esc", [HEADER, YES, NO2, "✻ Thinking… (esc to interrupt)"]],
    ["output starting with Esc", [HEADER, YES, NO2, "⏺ Esc pressed. Continuing."]],
    ["two hints", [HEADER, YES, NO2, "", HINT, HINT]],
    ["an unmeasured hint", [HEADER, YES, NO2, " Search · esc to cancel"]],
    ["a hint out of its column", [HEADER, YES, NO2, "                       esc to cancel"]],
    ["a hint in other casing", [HEADER, YES, NO2, " eSc TO canCEL"]],
    ["a hint with a prompt inside", [HEADER, YES, NO2, " tab to amend ❯ Search · esc to cancel"]],
    ["a later prompt's hint", [HEADER, YES, NO2, " ❯ Search · esc to cancel"]],
    // The rows.
    ["a row after the denial", [HEADER, YES, NO2, "   3. Other"]],
    ["rows out of order", [HEADER, YES, `   3. ${AUTO_MODE}`, NO2]],
    ["a skipped number", [HEADER, YES, NO3]],
    ["a first row that is not Yes", [HEADER, " ❯ 1. Retry", NO2]],
    ["two path rows", [HEADER, YES, `${PATH} from this project`, "   3. Yes, and always allow access to /tmp/y from this project", "   4. No"]],
    ["a No that is not the denial", [HEADER, YES, "   2. No restrictions"]],
    ["a No, that is not the denial", [HEADER, YES, "   2. No, tests passed."]],
    ["two carets on rows", [HEADER, YES, " ❯ 2. No"]],
    ["a caret after the denial", [HEADER, YES, "   2. No, and tell Claude what to do differently (esc)❯"]],
    ["a caret inside a label", [HEADER, YES, "   2. Yes, and always allow access to /tmp/›x from this project", NO3]],
    ["an ASCII caret", [HEADER, " > 1. Yes", NO2]],
    ["a row out of the columns", [HEADER, YES, "    2. No"]],
    ["rows far apart", [HEADER, YES, "", "", "", NO2]],
    ["output between rows", [HEADER, YES, "⏺ Done.", NO2]],
    ["an unmeasured middle row", [HEADER, YES, "   2. Yes, and always allow", NO3]],
    ["the same middle row twice", [HEADER, YES, `   2. ${AUTO_MODE}`, `   3. ${AUTO_MODE}`, "   4. No"]],
    ["output under a fixed row", [HEADER, YES, `   2. ${AUTO_MODE}`, "      ⏺ Done.", NO3]],
    // The path row.
    ["a blank path", [HEADER, YES, "   2. Yes, and always allow access to   from this project", NO3]],
    ["output after the ending", [HEADER, YES, `${PATH} from this project ⏺ Removed files from this project`, NO3]],
    ["output, then the ending again", [HEADER, YES, `${PATH} from this project ⏺ Done.`, "      from this project", NO3]],
    ["the ending given twice", [HEADER, YES, `${PATH} from this project`, "      from this project", NO3]],
    ["output between the row and its ending", [HEADER, YES, PATH, "⏺ Done.", "      from this project", NO3]],
    ["a two-digit row read as a wrap", [HEADER, YES, PATH, "  10. Other", "      from this project", NO3]],
    ["output under a complete path row", [HEADER, YES, `${PATH} from this project`, "⏺ Removed files from this project", NO3]],
    ["indented output that ends like the row", [HEADER, YES, PATH, "      rm -rf from this project", NO3]],
    ["the ending, then output", [HEADER, YES, PATH, "      from this project", "      ⏺ Done.", NO3]],
    ["a wrap that is not the ending", [HEADER, YES, `${PATH} from this`, "      ⏺ Done.", NO3]],
    ["an unindented ending", [HEADER, YES, `${PATH} from this`, "project", NO3]],
    ["an ending one column off", [HEADER, YES, PATH, "       from this project", NO3]],
    ["an ending indented with a no-break space", [HEADER, YES, `${PATH} from this`, "      \u00a0project", NO3]],
    ["an ending indented with an ideographic space", [HEADER, YES, `${PATH} from this`, "      \u3000project", NO3]],
  ])("presses nothing for %s", (_defect, lines) => {
    const screen = lines.join("\n");
    expect(keyFor(screen, true)).toBeNull();
    expect(keyFor(screen, false)).toBeNull();
  });

  // Only the measured bash frame: heading, description, rule, the command on ONE line, rule, question.
  // Another command, no frame, a wrapped or multi-line command, or a rule inside the command is no
  // dialog the phone answers.
  it("presses nothing for a bash dialog not showing exactly the recorded command", () => {
    const commandRow = "╌\n touch made_by_claude.txt\n";
    const shownAs = (shown: string) => BASH_DIALOG.replace(commandRow, `╌\n${shown}\n`);
    // The fixture's own description, so only the command decides each case.
    const ask = (command: string): PermissionAsk => ({
      toolName: "Bash",
      toolInput: { command, description: "Create an empty file named made_by_claude.txt" },
    });
    const screens: [string, PermissionAsk][] = [
      [BASH_DIALOG.replaceAll("made_by_claude.txt", "other.txt"), BASH_ASK],
      [
        BASH_DIALOG.split("\n")
          .filter((line) => !line.startsWith("╌") && line !== " touch made_by_claude.txt")
          .join("\n"),
        BASH_ASK,
      ],
      [BASH_DIALOG.replace(" Bash command\n", ""), BASH_ASK],
      [shownAs(" echo\n touch x"), ask("echo touch x")],
      [shownAs(" echo unexpected\n ╌\n touch made_by_claude.txt"), BASH_ASK],
      [shownAs(" touch made_by_claude.txt\n && ls"), ask("touch made_by_claude.txt && ls")],
      [shownAs(" printf a\n printf b"), ask("printf a\nprintf b")],
      [shownAs(" printf a"), ask("printf a\nprintf b")],
      [shownAs("  touch made_by_claude.txt"), BASH_ASK],
      [BASH_DIALOG.replace(`${"╌".repeat(40)}\n touch`, " more description\n touch"), BASH_ASK],
      [BASH_DIALOG.replace(`txt\n${"╌".repeat(40)}\n Do you`, "txt\n output\n Do you"), BASH_ASK],
      [BASH_DIALOG.replace(`${"╌".repeat(40)}\n touch`, "╌\n touch"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", " ❯ 1. Delete\n   2. Cancel\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", " see › here\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", "   1. Delete\n   2. Cancel\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", "  1. Delete\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", " > 1. Delete\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", " 12) Delete\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", " ╌╌╌\n"), BASH_ASK],
      [BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", "  indented output\n"), BASH_ASK],
    ];
    screens.forEach(([screen, recorded]) => {
      expect(keyFor(screen, true, recorded), screen).toBeNull();
      expect(keyFor(screen, false, recorded), screen).toBeNull();
    });
  });

  // The description may take up to three lines; a fourth means the heading is not this frame's.
  // The description is the call's own, word-wrapped onto at most three lines.
  it("reads the recorded description, wrapped onto up to three lines and no more", () => {
    const words = (count: number): string[] => Array.from({ length: count }, (_, at) => `part${at}`);
    const keyWithDescription = (count: number): string | null => {
      const screen = BASH_DIALOG.replace(
        " Create an empty file named made_by_claude.txt\n",
        words(count)
          .map((word) => ` ${word}\n`)
          .join(""),
      );
      const ask: PermissionAsk = { toolName: "Bash", toolInput: { command: "touch made_by_claude.txt", description: words(count).join(" ") } };
      return keyFor(screen, false, ask);
    };
    expect([1, 2, 3, 4].map(keyWithDescription)).toEqual(["4", "4", "4", null]);
  });

  // A description other than the recorded one, or none recorded, is another call's frame.
  it("presses nothing when the description shown is not the recorded one", () => {
    const shownAs = (description: string): string => BASH_DIALOG.replace(" Create an empty file named made_by_claude.txt\n", description);
    const screens: [string, PermissionAsk][] = [
      [shownAs(" >1. Delete\n >2. Cancel\n"), BASH_ASK],
      [shownAs(" 1.Delete\n 2.Cancel\n"), BASH_ASK],
      [shownAs(" Create an empty file named\n"), BASH_ASK],
      [shownAs(" Create an empty file named made_by_claude.txt\n extra\n"), BASH_ASK],
      [shownAs("~Create an empty file named made_by_claude.txt\n"), BASH_ASK],
      [BASH_DIALOG, { toolName: "Bash", toolInput: { command: "touch made_by_claude.txt" } }],
    ];
    screens.forEach(([screen, ask]) => expect(keyFor(screen, true, ask), screen).toBeNull());
  });

  // A frame whose rules are a few cells wide is a fragment of output, not the dialog's frame.
  it("presses only inside a frame of two equal rules at least 20 cells wide", () => {
    const withRules = (top: number, bottom: number): string => {
      const [first, ...rest] = BASH_DIALOG.split(/^╌+$/mu);
      return [first, "╌".repeat(top), rest[0], "╌".repeat(bottom), rest[1]].join("");
    };
    expect(withRules(40, 40)).toBe(BASH_DIALOG);
    const widths: [number, number][] = [
      [20, 20],
      [19, 19],
      [20, 21],
      [3, 3],
    ];
    expect(widths.map(([top, bottom]) => keyFor(withRules(top, bottom), true))).toEqual(["1", null, null, null]);
  });

  // Each dialog offers its own rows between Yes and No: the edit row on a bash screen, or the
  // bash rows on an edit screen, is a menu claude does not draw for that call.
  it("presses nothing when a middle row belongs to the other kind of dialog", () => {
    const allEdits = "   3. Yes, allow all edits during this session (shift+tab)";
    const autoMode = "   2. Yes, and switch to auto mode · auto mode handles these prompts for you";
    const bashRows = BASH_DIALOG.split("\n");
    const bashAt = bashRows.findIndex((line) => line.startsWith("   3. "));
    const withBashRow = (rows: string[], at: number, row: string): string => rows.map((line, index) => (index === at ? row : line)).join("\n");
    expect(keyFor(withBashRow(bashRows, bashAt, allEdits), true)).toBeNull();
    const editRows = EDIT_DIALOG.split("\n");
    const editAt = editRows.findIndex((line) => line.startsWith("   2. "));
    expect(keyFor(withBashRow(editRows, editAt, autoMode), true, EDIT_ASK)).toBeNull();
  });

  // The question line names the call: a dialog of the other kind, or about another file, is not
  // the one the ask is about, and a tool the phone does not answer gets no key at all.
  it("presses nothing for a dialog about a different call", () => {
    const editOf = (name: string) => EDIT_DIALOG.replace("app.ts?", `${name}?`);
    [
      keyFor(editOf("other.ts"), true, EDIT_ASK),
      keyFor(editOf("pp.ts"), true, EDIT_ASK),
      keyFor(editOf("src/app.ts"), true, EDIT_ASK),
      keyFor(editOf("/repo/src/app.ts"), true, EDIT_ASK),
      keyFor(editOf("/app.ts"), true, { toolName: "Edit", toolInput: { file_path: "/repo//app.ts" } }),
      keyFor(EDIT_DIALOG, true, BASH_ASK),
      keyFor(EDIT_DIALOG, true, { toolName: "Edit", toolInput: {} }),
      keyFor(BASH_DIALOG, true, EDIT_ASK),
      keyFor(BASH_DIALOG, true, { toolName: "Read", toolInput: { file_path: "/tmp/file" } }),
      keyFor(BASH_DIALOG, true, { toolName: "WebFetch", toolInput: { url: "https://example.com" } }),
      keyFor(BASH_DIALOG, true, { ...BASH_ASK, toolName: "mcp__shell__run" }),
      keyFor(EDIT_DIALOG, true, { toolName: "Edit", toolInput: { file_path: "/repo/other\\app.ts" } }),
    ].forEach((key) => expect(key).toBeNull());
    expect(keyFor(EDIT_DIALOG, false, { toolName: "MultiEdit", toolInput: { file_path: "C:\\repo\\app.ts" } })).toBe("3");
  });

  it("does not read a 'Not…' row as No", () => {
    const menu = [PROCEED, " ❯ 1. Yes", "   2. Not now", ""].join("\n");
    expect(keyFor(menu, false)).toBeNull();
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

  // The ask carries no call id, so the WHOLE input pairs it: two edits of one file differ only in
  // what they replace, and the one asked about must not lend its card to the other.
  it("pairs by the whole input, not by what the preview shows", () => {
    const edit = (newString: string) => ({ file_path: "/repo/src/app.ts", old_string: "a", new_string: newString });
    const ask: PermissionAsk = { toolName: "Edit", toolInput: edit("b") };
    expect(openPermissionOf([call("running", edit("b"), "Edit")], ask, "s1")?.toolUseId).toBe("toolu_1");
    expect(openPermissionOf([call("running", edit("c"), "Edit")], ask, "s1")).toBeNull();
  });

  // A background subagent keeps calling tools while the dialog waits (#4031): the ask is paired with
  // the last call of the agent that raised it, whoever called after.
  it("pairs with the asking agent's last call, through another agent's later calls", () => {
    const other = (agentId: string | undefined): RecordedCall => ({
      toolUseId: "toolu_9",
      toolName: "Read",
      toolInput: {},
      status: "running",
      ...(agentId ? { agentId } : {}),
    });
    expect(openPermissionOf([call("running"), other("a1")], ASK, "s1")?.toolUseId).toBe("toolu_1");
    const subAsk: PermissionAsk = { ...ASK, agentId: "a1" };
    expect(openPermissionOf([{ ...call("running"), agentId: "a1" }, other(undefined)], subAsk, "s1")?.toolUseId).toBe("toolu_1");
    expect(openPermissionOf([{ ...call("running"), agentId: "a1" }, other("a1")], subAsk, "s1")).toBeNull();
  });

  it("does not pair an ask with another agent's identical call", () => {
    expect(openPermissionOf([{ ...call("running"), agentId: "a1" }], ASK, "s1")).toBeNull();
    expect(openPermissionOf([call("running")], { ...ASK, agentId: "a1" }, "s1")).toBeNull();
    expect(openPermissionOf([{ ...call("running"), agentId: "a2" }], { ...ASK, agentId: "a1" }, "s1")).toBeNull();
  });
});

describe("askOutlivedBy", () => {
  const SUB_ASK: PermissionAsk = { ...ASK, agentId: "a1" };

  it("drops the ask on any hook of the agent that raised it", () => {
    ["PreToolUse", "PostToolUse", "Stop", "UserPromptSubmit", "SessionStart"].forEach((event) => {
      expect(askOutlivedBy(ASK, event, undefined)).toBe(true);
    });
    expect(askOutlivedBy(SUB_ASK, "PostToolUse", "a1")).toBe(true);
    expect(askOutlivedBy(SUB_ASK, "SubagentStop", "a1")).toBe(true);
  });

  it("keeps it through another agent's hooks and the dialog's own Notification", () => {
    expect(askOutlivedBy(ASK, "PreToolUse", "a1")).toBe(false);
    expect(askOutlivedBy(ASK, "SubagentStop", "a1")).toBe(false);
    expect(askOutlivedBy(SUB_ASK, "PreToolUse", undefined)).toBe(false);
    expect(askOutlivedBy(SUB_ASK, "PreToolUse", "a2")).toBe(false);
    expect(askOutlivedBy(ASK, "Notification", undefined)).toBe(false);
  });

  it("has nothing to drop without an ask", () => {
    expect(askOutlivedBy(undefined, "Stop", undefined)).toBe(false);
  });
});

describe("permissionSummaryOf", () => {
  it("takes the field the tool's dialog is about", () => {
    expect(permissionSummaryOf("Bash", { command: "ls", description: "list" })).toBe("ls");
    expect(permissionSummaryOf("Edit", { file_path: "/a/b.ts", old_string: "x" })).toBe("/a/b.ts");
    expect(permissionSummaryOf("MultiEdit", { file_path: "/a/b.ts", edits: [] })).toBe("/a/b.ts");
  });

  // Chosen by tool, not by which field is present: a stray field must not change the preview.
  it("ignores another tool's field in the input", () => {
    const mixed = { file_path: "/repo/src/app.ts", command: "ls", old_string: "a", new_string: "b" };
    expect(permissionSummaryOf("Edit", mixed)).toBe("/repo/src/app.ts");
    expect(permissionSummaryOf("MultiEdit", mixed)).toBe("/repo/src/app.ts");
    expect(permissionSummaryOf("Bash", mixed)).toBe("ls");
    expect(permissionSummaryOf("Bash", { file_path: "/a/b.ts" })).toBe("");
    expect(permissionSummaryOf("WebFetch", { url: "https://example.com" })).toBe("");
  });

  it("is empty for anything else, and capped", () => {
    expect(permissionSummaryOf("Bash", null)).toBe("");
    expect(permissionSummaryOf("Bash", "ls")).toBe("");
    expect(permissionSummaryOf("Bash", { command: 3 })).toBe("");
    expect(permissionSummaryOf("Bash", { command: "" })).toBe("");
    expect(permissionSummaryOf("Bash", { command: "x".repeat(1000) }).length).toBeLessThan(1000);
  });

  // A cut preview must not read as the whole command: an approval card showing `echo …` while the
  // call goes on to `&& deploy` would be approving something the phone never showed.
  it("marks a cut, and only a cut", () => {
    const whole = "a".repeat(300);
    expect(permissionSummaryOf("Bash", { command: whole })).toBe(whole);
    const cut = permissionSummaryOf("Bash", { command: whole + "b" });
    expect(cut.endsWith("…")).toBe(true);
    expect(cut).toHaveLength(300);
    const long = "echo " + "a".repeat(295);
    expect(permissionSummaryOf("Bash", { command: long + " && deploy" })).not.toBe(permissionSummaryOf("Bash", { command: long }));
  });

  it("keeps line breaks, which the phone draws as they are", () => {
    expect(permissionSummaryOf("Bash", { command: "echo first\necho second" })).toBe("echo first\necho second");
  });
});

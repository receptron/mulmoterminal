// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOME_SCOPE_SUFFIX } from "../../../../server/config/env.js";
import {
  tmuxSessionName,
  tmuxSessionTarget,
  tmuxPaneTarget,
  tmuxSessionIdsFrom,
  tmuxHoldsNothing,
  tmuxKillFrom,
  tmuxNewSessionArgs,
  TMUX_CONF_LINES,
  tmuxConfLinesFor,
  isResumableTmuxSession,
  parseTmuxEnvironment,
  parseAttachedClientCount,
  parseTmuxFlag,
  parseTmuxClientSessions,
  parseTmuxSessionActivity,
  parseTmuxTerminalModes,
  parseTmuxWindowSize,
  redrawTargets,
  planMsOverride,
  MS_OVERRIDE_ENTRY,
  parseTmuxPaneCwds,
  isScrubbedGlobalEnvEntry,
  tmuxClientUnsetNames,
  tmuxClientDroppedNames,
} from "../../../../server/infra/process/tmux";
import { parseTmuxPanePids } from "../../../../server/infra/process/tmux-pane-pids.js";

describe("tmuxSessionName", () => {
  it("prefixes the session id", () => {
    expect(tmuxSessionName("abc-123")).toBe("mt-abc-123");
  });
});

// tmux resolves `-t NAME` by PREFIX when nothing matches exactly, so a target built out of a bare
// name answers for somebody else's session — on `kill-session` as much as on `capture-pane` (#2192).
// The `=` that stops it is spelled differently per target KIND, and getting that wrong fails SILENTLY
// rather than loudly, which is what these pin.
//
// Measured on tmux 3.6a holding only `mt-<uuid>-suffix`, against the bare name `mt-<uuid>`:
//   has-session / capture-pane / display-message / list-clients / kill-session  -> all exit 0
//   display-message answered with the OTHER session's `#{session_name}`
// and, with a pane target given the bare `=NAME` while the session existed EXACTLY:
//   capture-pane     -> exit 1, "can't find pane"
//   display-message  -> exit 0 and an EMPTY line, which every parser here reads as "tmux cannot say"
describe("exact-match tmux targets", () => {
  it("builds a session target that tmux matches exactly", () => {
    expect(tmuxSessionTarget("abc-123")).toBe("=mt-abc-123");
  });

  // The trailing colon is the whole difference between a pane target and nothing at all.
  it("builds a pane target, which needs the session separator as well as the =", () => {
    expect(tmuxPaneTarget("abc-123")).toBe("=mt-abc-123:");
    expect(tmuxPaneTarget("abc-123")).not.toBe(tmuxSessionTarget("abc-123"));
  });

  it("keeps the bare name available for the places that take a NAME rather than a target", () => {
    expect(tmuxSessionName("abc-123")).toBe("mt-abc-123");
    expect(tmuxSessionTarget("abc-123")).toBe(`=${tmuxSessionName("abc-123")}`);
  });
});

// Fail-closed over the source, because the defect this closes is not in any one line — it is in the
// next one somebody adds. A new `-t` spelled by hand re-opens prefix matching with nothing failing:
// the command runs, exits 0, and answers for another session. So the SOURCE is the assertion.
//
// It checks the KIND too, not just that some builder was used. A session target on `capture-pane`
// fails at run time; a pane target on `has-session` never matches. Neither is visible from the diff.
const TMUX_SOURCE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "server", "infra", "process", "tmux.ts");

// Which builder each subcommand's target must come from. The pairing was measured on tmux 3.6a, not
// read off a man page — see the block above.
const TARGET_BUILDER_FOR: Record<string, string> = {
  "has-session": "tmuxSessionTarget",
  "kill-session": "tmuxSessionTarget",
  "list-clients": "tmuxSessionTarget",
  "show-environment": "tmuxSessionTarget",
  // Measured on tmux 3.7b: `set-environment -t =mt-<id> -u NAME` unsets it on that session.
  "set-environment": "tmuxSessionTarget",
  "capture-pane": "tmuxPaneTarget",
  "display-message": "tmuxPaneTarget",
  "send-keys": "tmuxPaneTarget",
  // Measured on tmux 3.6a: its format is that pane's, and what it runs is given a target of its own, checked below.
  "if-shell": "tmuxPaneTarget",
  "set-option": "tmuxPsmuxSessionTarget",
};

// `refresh-client -t` names a CLIENT: a tty path tmux itself just handed back, never a session name.
const CLIENT_TARGET = '"refresh-client", "-t", tty';

describe("every tmux target in server/infra/process/tmux.ts is built exactly", () => {
  const lines = readFileSync(TMUX_SOURCE_PATH, "utf8")
    .split("\n")
    .map((text, i) => ({ text, line: i + 1 }))
    .filter(({ text }) => text.includes('"-t"'));

  it("finds the call sites at all, so an empty sweep cannot pass for a clean one", () => {
    expect(lines.length).toBeGreaterThanOrEqual(8);
  });

  it("uses the builder that matches each subcommand's target kind", () => {
    const wrong = lines
      .filter(({ text }) => !text.includes(CLIENT_TARGET))
      .map(({ text, line }) => {
        const subcommand = Object.keys(TARGET_BUILDER_FOR).find((name) => text.includes(`"${name}"`));
        if (subcommand === undefined) return `${line}: -t on a subcommand this spec does not know`;
        const builder = TARGET_BUILDER_FOR[subcommand];
        return text.includes(`"-t", ${builder}(`) ? null : `${line}: ${subcommand} must target with ${builder}()`;
      })
      .filter((complaint): complaint is string => complaint !== null);
    expect(wrong).toEqual([]);
  });

  it("targets a pane exactly in a command handed to tmux as one string", () => {
    const source = readFileSync(TMUX_SOURCE_PATH, "utf8");
    expect(new Set(source.match(/ -t \$\{[^}]*\}/g))).toEqual(new Set([" -t ${tmuxPaneTarget(id)}"]));
    expect(source.match(/typingPlan\([^,]*, [^,]*,/g)).toEqual(["typingPlan(chunk, tmuxPaneTarget(id),"]);
    const typing = readFileSync(TMUX_SOURCE_PATH.replace(/tmux\.ts$/, "tmux-typing.ts"), "utf8");
    expect(new Set(typing.match(/ -t (?:\$\{[^}]*\}|\S+)/g))).toEqual(new Set([" -t ${pane}"]));
  });

  // The bare name is what the bug was. Nothing may pass it as a target again.
  it("passes no bare session name as a target", () => {
    const bare = lines.filter(({ text }) => text.includes('"-t", tmuxSessionName(')).map(({ line }) => line);
    expect(bare).toEqual([]);
  });
});

describe("tmuxNewSessionArgs", () => {
  const args = tmuxNewSessionArgs("id1", "/bin/zsh", ["-lc", "exec codex"], "/proj");

  it("targets our isolated tmux server and config", () => {
    expect(args.slice(0, 4)).toEqual(["-L", `mulmoterminal${HOME_SCOPE_SUFFIX}`, "-f", expect.stringMatching(/tmux\.conf$/)]);
  });
  it("uses new-session -A (create-or-attach) with the mt- session name and cwd", () => {
    expect(args).toContain("new-session");
    expect(args).toContain("-A");
    expect(args[args.indexOf("-s") + 1]).toBe("mt-id1");
    expect(args[args.indexOf("-c") + 1]).toBe("/proj");
  });
  it("passes the program + its args after `--` (so flags aren't parsed by tmux)", () => {
    const dashdash = args.indexOf("--");
    expect(dashdash).toBeGreaterThan(0);
    expect(args.slice(dashdash + 1)).toEqual(["/bin/zsh", "-lc", "exec codex"]);
  });

  // Without -u a client that finds no UTF-8 locale name writes one `_` per cell for anything
  // DEC ACS cannot express — Japanese arrives as pairs of underscores (#1634). It is a tmux
  // GLOBAL flag, so it only counts before the command.
  it("forces UTF-8 output with -u, before `new-session`", () => {
    expect(args.indexOf("-u")).toBeGreaterThan(-1);
    expect(args.indexOf("-u")).toBeLessThan(args.indexOf("new-session"));
  });

  // #3272: agents only. A shell's status is its last command's, so it must not be recorded.
  it("starts the program under the exit recorder only when asked, its argv intact", () => {
    expect(args).not.toContain("/bin/sh");
    const recording = tmuxNewSessionArgs(
      "id1",
      "/bin/zsh",
      ["-lc", "exec codex"],
      "/proj",
      { MULMOTERMINAL_PORT: "34567", MULMOTERMINAL_SESSION_ID: "abc" },
      { recordExit: true },
    );
    const dashdash = recording.indexOf("--");
    expect(recording[dashdash + 1]).toBe("/bin/sh");
    expect(recording.slice(-4)).toEqual(["mt-id1", "/bin/zsh", "-lc", "exec codex"]);
    // What the user opens beside the program is told so by the session's own environment.
    const given = ["-e", "MULMOTERMINAL_PORT=34567", "-e", "MULMOTERMINAL_SESSION_ID=abc", "-e", "MULMOTERMINAL_PROCESS=other"];
    expect(recording.slice(0, dashdash).slice(-given.length)).toEqual(given);
  });

  it("passes no -e when there is no per-session environment", () => {
    expect(args).not.toContain("-e");
  });

  // A pane takes the tmux SERVER's environment, which outlives any one session — so a
  // per-session value has to be set ON the session with -e, never exported into our own env.
  describe("with a per-session environment", () => {
    const withEnv = tmuxNewSessionArgs("id1", "/bin/zsh", ["-lc", "exec claude"], "/proj", { MULMOTERMINAL_PORT: "34567", MULMOTERMINAL_SESSION_ID: "abc" });

    it("sets each variable with -e KEY=VALUE", () => {
      expect(withEnv).toContain("-e");
      expect(withEnv).toContain("MULMOTERMINAL_PORT=34567");
      expect(withEnv).toContain("MULMOTERMINAL_SESSION_ID=abc");
    });

    // After `--` they would be arguments to the program, not tmux flags.
    it("keeps them before `--`, and the program after it", () => {
      const dashdash = withEnv.indexOf("--");
      expect(withEnv.indexOf("MULMOTERMINAL_PORT=34567")).toBeLessThan(dashdash);
      expect(withEnv.slice(dashdash + 1)).toEqual(["/bin/zsh", "-lc", "exec claude"]);
    });
  });
});

describe("TMUX_CONF_LINES", () => {
  // Regression: without `mouse on`, tmux's default alternate-scroll turns the wheel into
  // ↑/↓ arrows inside claude — cycling input history instead of scrolling the terminal.
  it("enables mouse so the wheel scrolls the program instead of cycling history", () => {
    expect(TMUX_CONF_LINES).toContain("set -g mouse on");
  });

  // Regression: tmux swallows a program's OSC 52 unless set-clipboard is on AND the outer
  // terminal is known to support it (the Ms override) — else Claude's auto-copy (#206)
  // never reaches the browser clipboard inside grid terminals.
  it("forwards OSC 52 to the outer terminal (Claude's auto-copy → browser clipboard)", () => {
    expect(TMUX_CONF_LINES).toContain("set -g set-clipboard on");
    expect(TMUX_CONF_LINES.some((l) => l.includes("terminal-overrides") && l.includes("Ms="))).toBe(true);
  });

  // #978: tmux's copy-mode wheel default is `send -X -N 5 scroll-up` — a plain shell pane has no
  // mouse mode, so the wheel enters copy-mode and the scrollback moved five lines at a time,
  // which reads as a jerky paragraph-sized jump. One line per report is the smooth end of it; the
  // client's TRACKPAD_GAIN is calibrated against this number, so the two change together.
  it("scrolls copy-mode one line per wheel report, not tmux's default five", () => {
    ["copy-mode", "copy-mode-vi"].forEach((table) => {
      expect(TMUX_CONF_LINES).toContain(`bind -T ${table} WheelUpPane select-pane \\; send -X -N 1 scroll-up`);
      expect(TMUX_CONF_LINES).toContain(`bind -T ${table} WheelDownPane select-pane \\; send -X -N 1 scroll-down`);
    });
  });

  // `send -X` acts on the ACTIVE pane, so tmux's own default selects the pane under the pointer
  // first. Dropping that (the tempting way to write "just change the 5 to a 1") scrolls the
  // focused pane while the pointer is over another split — a worse bug than the one being fixed.
  it("keeps tmux's pane selection, so a split under the pointer is the one that scrolls", () => {
    TMUX_CONF_LINES.filter((l) => l.includes("Wheel")).forEach((line) => {
      expect(line).toContain("select-pane \\;");
    });
  });

  // In a conf FILE the separator must be escaped: a bare `;` ends the bind-key, leaving the key
  // bound to `select-pane` alone and running the scroll once at startup.
  it("escapes the command separator so the bind carries both commands", () => {
    TMUX_CONF_LINES.filter((l) => l.includes("Wheel")).forEach((line) => {
      expect(line).not.toMatch(/[^\\];/);
    });
  });

  // Both tables, because which one is live follows `mode-keys`, which tmux derives from $EDITOR:
  // binding only `copy-mode` leaves anyone with a vi-ish EDITOR on the five-line jump.
  it("binds both copy-mode tables, since mode-keys decides which is live", () => {
    expect(TMUX_CONF_LINES.filter((l) => l.includes("WheelUpPane"))).toHaveLength(2);
  });

  // tmux strips a program's OSC 8 unless told the outer terminal has the `hyperlinks` feature —
  // without this, Claude Code's `PR #123` links never reach xterm (#783).
  it("declares the hyperlinks feature so tmux forwards OSC 8", () => {
    expect(TMUX_CONF_LINES).toContain("set -as terminal-features '*:hyperlinks'");
  });
});

// psmux 3.4.0 has no `terminal-features`: it rejects the option and prints the rejection into the
// first pane every new server opens (#3204), while forwarding OSC 8 to its client with no
// declaration at all. So the line is left out for psmux and nothing else moves.
describe("tmuxConfLinesFor", () => {
  it("hands a real tmux the whole conf, the same array", () => {
    expect(tmuxConfLinesFor(false)).toBe(TMUX_CONF_LINES);
  });

  it("leaves terminal-features out for psmux", () => {
    expect(tmuxConfLinesFor(true).some((line) => line.includes("terminal-features"))).toBe(false);
  });

  it("drops exactly that one line and keeps the rest in order", () => {
    expect(tmuxConfLinesFor(true)).toEqual(TMUX_CONF_LINES.filter((line) => !line.includes("terminal-features")));
    expect(tmuxConfLinesFor(true)).toHaveLength(TMUX_CONF_LINES.length - 1);
  });

  // psmux 3.4.0 knows `terminal-overrides` (the one warning the report shows is for the other
  // option), and the Ms entry is what carries OSC 52 on a real tmux — no reason to take it from psmux.
  it("keeps the terminal-overrides Ms entry and set-clipboard for psmux", () => {
    const lines = tmuxConfLinesFor(true);
    expect(lines.some((l) => l.includes("terminal-overrides") && l.includes("Ms="))).toBe(true);
    expect(lines).toContain("set -g set-clipboard on");
  });

  // Not cosmetic any more: the size check compares `window_height` against the client's, and a
  // status line reserves a row — so with the bar on, every resize would read as a disagreement and
  // nudge the pty for nothing (#957). Measured: with the bar on, `client=80x24` vs `window=80x23`.
  it("turns the status line off, which the window/client size comparison depends on", () => {
    expect(TMUX_CONF_LINES).toContain("set -g status off");
  });

  // #783: tmux strips OSC 8 hyperlinks (Claude's statusline `PR #NNNN`) unless told the outer
  // terminal has the `hyperlinks` feature — same shape as the Ms override above.
  it("forwards OSC 8 hyperlinks to the outer terminal", () => {
    expect(TMUX_CONF_LINES.some((l) => l.includes("terminal-features") && l.includes("hyperlinks"))).toBe(true);
  });

  // Regression (#740): with DOUBLE quotes tmux escape-processes the value while parsing the
  // conf — `\E` becomes a bare `E` and `\007` a raw BEL — so the stored capability emits
  // `E]52;…` as literal text and the clipboard write never happens. Measured on tmux 3.6a.
  it("single-quotes the Ms override so tmux stores `\\E` rather than eating it", () => {
    const line = TMUX_CONF_LINES.find((l) => l.includes("Ms="));
    expect(line).toBe(`set -ag terminal-overrides ',${MS_OVERRIDE_ENTRY}'`);
    expect(line).not.toContain('"');
    expect(MS_OVERRIDE_ENTRY).toContain("Ms=\\E]52;");
  });
});

describe("planMsOverride", () => {
  // Captured from a real `tmux -L … show -g terminal-overrides` on tmux 3.6a. tmux doubles
  // each stored backslash on the way out, so a working entry reads `Ms=\\E]52;`.
  const DEFAULT_ONLY = "terminal-overrides[0] linux*:AX@\n";
  const WORKING = `${DEFAULT_ONLY}terminal-overrides[1] "*:Ms=\\\\E]52;%p1%s;%p2%s\\\\007"\n`;
  const BROKEN = `${DEFAULT_ONLY}terminal-overrides[1] "*:Ms=E]52;%p1%s;%p2%s\\a"\n`;

  it("appends when the server has no OSC 52 override yet", () => {
    expect(planMsOverride(DEFAULT_ONLY)).toEqual({ kind: "append" });
    expect(planMsOverride("")).toEqual({ kind: "append" });
  });

  it("leaves a correctly-stored override alone", () => {
    expect(planMsOverride(WORKING)).toEqual({ kind: "ok" });
  });

  // A server started before #740 keeps the broken value for its whole life — rewriting that
  // one index is the only way an upgrade reaches it.
  it("rewrites the entry a pre-fix server stored with the escape eaten", () => {
    expect(planMsOverride(BROKEN)).toEqual({ kind: "replace", index: 1 });
  });

  it("ignores overrides that are not ours", () => {
    expect(planMsOverride("terminal-overrides[0] xterm*:XT\nterminal-overrides[1] screen*:Ms@\n")).toEqual({ kind: "append" });
  });
});

describe("isResumableTmuxSession", () => {
  const none = () => false;
  const empty = new Set<string>();

  it("keeps a session that is live, a grid session, or has a Claude/Codex transcript", () => {
    expect(isResumableTmuxSession("a", new Set(["a"]), empty, empty, none)).toBe(true); // live pty
    expect(isResumableTmuxSession("b", empty, new Set(["b"]), empty, none)).toBe(true); // persisted grid session
    expect(isResumableTmuxSession("c", empty, empty, new Set(["c"]), none)).toBe(true); // Claude transcript on disk
    expect(isResumableTmuxSession("d", empty, empty, empty, (id) => id === "d")).toBe(true); // Codex rollout on disk
  });

  it("treats a session tracked nowhere as a pure orphan (reap-able)", () => {
    expect(isResumableTmuxSession("z", new Set(["a"]), new Set(["b"]), new Set(["c"]), (id) => id === "d")).toBe(false);
  });
});

describe("parseTmuxEnvironment", () => {
  it("reads plain NAME=value lines", () => {
    const env = parseTmuxEnvironment("HOME=/Users/u\nPATH=/usr/bin:/bin\n");
    expect(env.get("HOME")).toBe("/Users/u");
    expect(env.get("PATH")).toBe("/usr/bin:/bin");
    expect(env.size).toBe(2);
  });

  it("omits vars already flagged for removal (rendered as -NAME)", () => {
    const env = parseTmuxEnvironment("-PREFIX\nHOME=/Users/u\n");
    expect(env.has("PREFIX")).toBe(false);
    expect(env.get("HOME")).toBe("/Users/u");
  });

  it("keeps a multi-line value whole instead of reading its lines as new vars", () => {
    const env = parseTmuxEnvironment("SSH_KEY=-----BEGIN-----\nabc\n-----END-----\nHOME=/Users/u\n");
    expect(env.get("SSH_KEY")).toBe("-----BEGIN-----\nabc\n-----END-----");
    expect(env.get("HOME")).toBe("/Users/u");
  });

  // Regression: a naive line split read a multi-line value's continuations as
  // variable names, so a line beginning `PATH=` inside an exported bash function
  // would have clobbered the real PATH. A name we can't parse is skipped whole —
  // we only ever act on plainly-named vars, so silence is the safe outcome.
  it("never lets a continuation line inside an unparseable var become a var", () => {
    const env = parseTmuxEnvironment("BASH_FUNC_ls%%=() {\n  PATH=/injected\n}\nPATH=/usr/bin\n");
    expect(env.get("PATH")).toBe("/usr/bin");
    expect([...env.keys()]).toEqual(["PATH"]);
  });

  it("does not let the trailing newline extend the last value", () => {
    expect(parseTmuxEnvironment("PATH=/usr/bin\n").get("PATH")).toBe("/usr/bin");
  });

  it("keeps an empty value, and tolerates empty output", () => {
    expect(parseTmuxEnvironment("EMPTY=\n").get("EMPTY")).toBe("");
    expect(parseTmuxEnvironment("").size).toBe(0);
  });
});

// What a running tmux server's global environment must not keep. The server outlives every
// mulmoterminal restart, so a name that got in there once is handed to new panes forever — an
// upgrade alone does not fix it (#451, #989, #1919).
//
// PORT is judged by its VALUE, not by its name: the only one that is ours is the port we are
// listening on, and a cell that inherits it binds the address we are holding (#1857).
describe("isScrubbedGlobalEnvEntry", () => {
  const BOUND = "34601";

  it("scrubs the key we leaked ourselves, and launcher context", () => {
    expect(isScrubbedGlobalEnvEntry("ANTHROPIC_API_KEY", "sk-ant-x", BOUND)).toBe(true);
    ["PREFIX", "npm_config_registry", "INIT_CWD"].forEach((name) => expect(isScrubbedGlobalEnvEntry(name, "x", BOUND), name).toBe(true));
  });

  // NODE_ENV is the deliberate omission (#989): we never read it, so no value under that name is
  // identifiable as ours and taking it would be the bug #955 refused to introduce. MULMOTERMINAL_PORT
  // is how a cell finds this server (#1873) and is set per pane, not globally.
  it("leaves alone what is the user's, and what a session is given on purpose", () => {
    ["NODE_ENV", "MULMOTERMINAL_PORT", "HOME", "PATH", "CLIENT_PORT", "PORTAL"].forEach((name) =>
      expect(isScrubbedGlobalEnvEntry(name, BOUND, BOUND), name).toBe(false),
    );
  });

  it("takes the port we are listening on, whoever put it there", () => {
    expect(isScrubbedGlobalEnvEntry("PORT", BOUND, BOUND)).toBe(true);
  });

  // A tmux server outlives the run that admitted a user's PORT, and the next run may carry no PORT
  // at all. Judging by "is it what WE are carrying" would take the value away on that restart —
  // the cell would lose a setting the direct-PTY path keeps (codex-review iter-2).
  it("keeps a user's PORT across a restart that carries none of its own", () => {
    expect(isScrubbedGlobalEnvEntry("PORT", "3000", BOUND)).toBe(false);
  });

  // The accepted limit, pinned so it is a decision rather than a gap: a leftover naming a port we
  // are not on cannot cost us our address, and nothing tells it from a value the user set.
  it("leaves a stale value that names some other port", () => {
    expect(isScrubbedGlobalEnvEntry("PORT", "34567", BOUND)).toBe(false);
  });

  // A real tmux server inherits the client's environment, so a marker that reached it once stays in
  // `show-environment -g` for every pane unless the scrub takes it (#3233).
  it("takes Volta's recursion marker from a real tmux server too", () => {
    expect(isScrubbedGlobalEnvEntry("_VOLTA_TOOL_RECURSION", "1", BOUND)).toBe(true);
  });

  it("leaves a name it has no rule for", () => {
    expect(isScrubbedGlobalEnvEntry("SOME_OTHER", "1", BOUND)).toBe(false);
  });
});

// A running server can be scrubbed; one that does not exist yet cannot. `new-session` starts it and
// it keeps the client's environment for life, so our own bind port is dropped from the client too.
describe("tmuxClientUnsetNames", () => {
  it("drops PORT when what we carry IS the port we bind", () => {
    expect([...tmuxClientUnsetNames("34719", "34719")]).toEqual(["PORT"]);
  });

  it("keeps the user's own PORT that --port displaced, and adds nothing when we carry none", () => {
    expect([...tmuxClientUnsetNames("3000", "34601")]).toEqual([]);
    expect([...tmuxClientUnsetNames(undefined, "34567")]).toEqual([]);
  });
});

// A server started inside a psmux pane carries PSMUX_SESSION, and a psmux client seeing it refuses
// to start or attach a session on any server (#4175). Literal names, so dropping one goes red here.
describe("tmuxClientDroppedNames", () => {
  it("names every psmux pane variable on psmux", () => {
    expect([...tmuxClientDroppedNames(true)].sort()).toEqual([
      "PSMUX_ACTIVE",
      "PSMUX_SESSION",
      "PSMUX_SESSION_NAME",
      "PSMUX_TARGET_SESSION",
      "TMUX",
      "TMUX_PANE",
    ]);
  });

  it("names nothing for a real tmux, whose client keeps TMUX as before", () => {
    expect(tmuxClientDroppedNames(false)).toEqual([]);
  });
});

describe("parseTmuxFlag", () => {
  it("reads the two values tmux prints", () => {
    expect(parseTmuxFlag("1\n")).toBe(true);
    expect(parseTmuxFlag("0\n")).toBe(false);
    expect(parseTmuxFlag(" 1 ")).toBe(true);
  });

  // A missing session makes `display-message` print an empty line and exit 0, so "" must not read
  // as "left copy-mode" — that would take the banner down while the keys are still being eaten.
  it("returns null for anything else", () => {
    ["", "\n", "2", "true", "01", "no server running", "1\n1"].forEach((stdout) => expect(parseTmuxFlag(stdout)).toBeNull());
  });
});

describe("parseAttachedClientCount", () => {
  it("reads the client count", () => {
    expect(parseAttachedClientCount("2\n")).toBe(2);
    expect(parseAttachedClientCount("0")).toBe(0);
  });

  // The caller decides whether to KILL a session, so "we could not tell" has to be
  // distinguishable from "nobody is attached" — null, never 0.
  it("returns null for anything that is not a count", () => {
    expect(parseAttachedClientCount("")).toBeNull();
    expect(parseAttachedClientCount("no server running")).toBeNull();
    expect(parseAttachedClientCount("-1")).toBeNull();
    expect(parseAttachedClientCount("1.5")).toBeNull();
  });
});

describe("parseTmuxClientSessions", () => {
  // One line per CLIENT, so the count of a session is how many times its name appears — two
  // mulmoterminal processes on one session is exactly the case this has to see (#1207).
  it("counts the clients on each of our sessions", () => {
    expect(parseTmuxClientSessions("mt-a\nmt-b\nmt-a\n")).toEqual(
      new Map([
        ["a", 2],
        ["b", 1],
      ]),
    );
  });

  it("ignores sessions that are not ours, and empty output", () => {
    expect(parseTmuxClientSessions("someone-elses\nmt-a\n")).toEqual(new Map([["a", 1]]));
    expect(parseTmuxClientSessions("")).toEqual(new Map());
  });

  // A session with no client does not appear at all, which is what makes "absent" mean zero
  // rather than unknown — the caller can only tell the two apart from the CALL failing.
  it("has no entry for a session nobody holds", () => {
    expect(parseTmuxClientSessions("mt-a\n").has("b")).toBe(false);
  });

  it("survives CRLF", () => {
    expect(parseTmuxClientSessions("mt-a\r\nmt-a\r\n")).toEqual(new Map([["a", 2]]));
  });
});

// Fields, in order: alternate_on, mouse_standard_flag, mouse_button_flag, mouse_all_flag,
// mouse_utf8_flag, mouse_sgr_flag, bracket_paste_flag.
describe("parseTmuxTerminalModes", () => {
  // Measured on a live Claude Code 2.1.220 pane under tmux 3.6a.
  it("reads a mouse TUI's pane as the alternate buffer plus its tracking and SGR modes", () => {
    expect(parseTmuxTerminalModes("1,0,0,1,0,1\n")).toEqual([1049, 1003, 1006]);
  });

  it("reads a plain shell's pane as nothing to restore", () => {
    expect(parseTmuxTerminalModes("0,0,0,0,0,0,0\n")).toEqual([]);
  });

  // #2990: a program that turned bracketed paste on once, long before the replay's tail begins.
  it("restores bracketed paste, alone or with the screen and mouse modes", () => {
    expect(parseTmuxTerminalModes("0,0,0,0,0,0,1\n")).toEqual([2004]);
    expect(parseTmuxTerminalModes("1,0,1,0,0,1,1\n")).toEqual([1049, 1002, 1006, 2004]);
  });

  it("does not restore bracketed paste once the program turned it off", () => {
    expect(parseTmuxTerminalModes("1,0,1,0,0,1,0\n")).toEqual([1049, 1002, 1006]);
  });

  // A tmux older than the variable renders it empty: the other modes still come back, and
  // bracketed paste is simply not restored there.
  it("leaves bracketed paste out when this tmux has no such variable", () => {
    expect(parseTmuxTerminalModes("1,0,1,0,0,1,\n")).toEqual([1049, 1002, 1006]);
  });

  it("maps the older tracking flags too", () => {
    expect(parseTmuxTerminalModes("1,1,1,0,1,1")).toEqual([1049, 1000, 1002, 1005, 1006]);
  });

  // A tmux that doesn't know a variable renders it EMPTY. The remaining fields must keep their
  // own modes rather than sliding onto the previous one.
  it("keeps the fields aligned when a variable is unknown to this tmux", () => {
    expect(parseTmuxTerminalModes("1,0,0,,,1")).toEqual([1049, 1006]);
  });

  it("restores nothing from output tmux could not produce", () => {
    expect(parseTmuxTerminalModes("")).toEqual([]);
    expect(parseTmuxTerminalModes("no server running")).toEqual([]);
  });
});

// Fields: `#{client_pid} #{client_tty}`.
describe("redrawTargets", () => {
  const OUR_PID = 29421;

  it("repaints our own client", () => {
    expect(redrawTargets(`${OUR_PID} /dev/ttys019\n`, OUR_PID)).toEqual(["/dev/ttys019"]);
  });

  // tmux promises nothing about the order of list-clients, so taking the first line would send the
  // repaint to another server's browser and leave this one showing the half-built screen.
  it("picks ours out of a session several clients are attached to, wherever it is listed", () => {
    const listed = `40100 /dev/ttys002\n${OUR_PID} /dev/ttys019\n40200 /dev/ttys044\n`;
    expect(redrawTargets(listed, OUR_PID)).toEqual(["/dev/ttys019"]);
  });

  // Repainting someone else's client is harmless; repainting nobody is the bug itself.
  it("falls back to every client when our pid is not in the list", () => {
    const listed = `40100 /dev/ttys002\n40200 /dev/ttys044\n`;
    expect(redrawTargets(listed, OUR_PID)).toEqual(["/dev/ttys002", "/dev/ttys044"]);
  });

  it("has nothing to repaint when no client is attached", () => {
    expect(redrawTargets("", OUR_PID)).toEqual([]);
    expect(redrawTargets("\n \n", OUR_PID)).toEqual([]);
  });

  it("ignores a line that carries no tty", () => {
    expect(redrawTargets(`${OUR_PID}\n${OUR_PID} /dev/ttys019\n`, OUR_PID)).toEqual(["/dev/ttys019"]);
  });
});

describe("parseTmuxWindowSize", () => {
  it("reads the pair tmux prints", () => {
    expect(parseTmuxWindowSize("120x40\n")).toEqual({ cols: 120, rows: 40 });
  });

  // Every non-answer must read as "don't know", never as a disagreement: the caller RESIZES a
  // live session on a disagreement, and tmux answers with an error line for a session that has
  // gone (#957).
  it("refuses anything that is not a pair of numbers", () => {
    expect(parseTmuxWindowSize("")).toBeNull();
    expect(parseTmuxWindowSize("can't find session: mt-x")).toBeNull();
    expect(parseTmuxWindowSize("120x")).toBeNull();
    expect(parseTmuxWindowSize("x40")).toBeNull();
    expect(parseTmuxWindowSize("120x40x10")).toBeNull();
    expect(parseTmuxWindowSize("-1x40")).toBeNull();
  });
});

// When tmux last saw each session do anything (#1478) — the number that separates "working while I
// was away" from "abandoned three days ago" in the Settings list.
describe("parseTmuxSessionActivity", () => {
  it("reads the epoch second of each of our sessions", () => {
    expect(parseTmuxSessionActivity("mt-a 1700000000\nmt-b 1700000900\n")).toEqual(
      new Map([
        ["a", 1700000000],
        ["b", 1700000900],
      ]),
    );
  });

  it("takes the later of a client's keys and what the host typed by name", () => {
    expect(parseTmuxSessionActivity("mt-a 200 100\nmt-b 100 200\n")).toEqual(
      new Map([
        ["a", 200],
        ["b", 200],
      ]),
    );
  });

  it("ignores sessions outside our prefix — the user's own tmux is not ours to list", () => {
    expect(parseTmuxSessionActivity("work 1700000000\nmt-a 1700000001\n")).toEqual(new Map([["a", 1700000001]]));
  });

  // A line tmux gave us without a number, or with something that is not one, must drop out rather
  // than land as NaN and render as an age nobody can read.
  it.each(["mt-a", "mt-a notanumber", ""])("drops the unusable line %j", (line) => {
    expect(parseTmuxSessionActivity(line)).toEqual(new Map());
  });
});

// The pane pid -> session map, which is how a process started BY an agent is traced back to the
// session it belongs to when nothing was handed to it (server/session/bridge-session.ts). The
// FORMAT is the fragile part — it is a tmux format string, and a change to it would silently
// return an empty map, which reads as "no session owns this bridge" and withholds every GUI tool.
describe("parseTmuxPanePids", () => {
  it("keeps only our own sessions, keyed by pane pid", () => {
    const panes = parseTmuxPanePids(["2220 mt-aaaa-1111", "3300 someone-elses-session", "4400 mt-bbbb-2222"].join("\n"));
    expect(panes).toEqual(
      new Map([
        [2220, "aaaa-1111"],
        [4400, "bbbb-2222"],
      ]),
    );
  });

  it("ignores a row it cannot read rather than inventing a pid", () => {
    expect(parseTmuxPanePids(["", "not-a-pid mt-aaaa", "0 mt-bbbb", "-3 mt-cccc", "2220"].join("\n"))).toEqual(new Map());
  });
});

// A pane standing in a worktree is what keeps it off the removal list, so a path that is dropped
// or cut short here offers a worktree somebody's shell is in.
describe("tmuxKillFrom", () => {
  it.each<[string, number | null, string]>([
    ["ended", 0, ""],
    ["absent", 1, "can't find session: mt-aaaa\n"],
    ["absent", 1, "no server running on /tmp/tmux-501/mulmoterminal\n"],
    ["unknown", 1, "error connecting to /tmp/tmux-501/mulmoterminal (Permission denied)\n"],
    ["unknown", 1, ""],
    ["unknown", null, "can't find session: mt-aaaa\n"],
  ])("says %s for status %s and %j", (expected, status, stderr) => {
    expect(tmuxKillFrom({ status, stderr })).toBe(expected);
  });
});

describe("parseTmuxPaneCwds", () => {
  it("keeps our panes' directories whole, spaces included", () => {
    const stdout = ["mt-aaaa\t/repo/wt one", "other\t/elsewhere", "mt-bbbb\t/repo/wt-two"].join("\n");
    expect(parseTmuxPaneCwds(stdout)).toEqual([
      { session: "aaaa", cwd: "/repo/wt one" },
      { session: "bbbb", cwd: "/repo/wt-two" },
    ]);
  });

  it("ignores a row without a tab, and says of which pane no directory is named", () => {
    expect(parseTmuxPaneCwds(["", "mt-aaaa /no/tab", "mt-bbbb\t", "mt-cccc\t  "].join("\n"))).toEqual([
      { session: "bbbb", cwd: null },
      { session: "cccc", cwd: null },
    ]);
  });
});

// Three answers, not two: tmux holding nothing and tmux unable to answer are different facts, and
// a caller deciding whether a session still exists must not read the second as the first
// (CodeRabbit, PR #2002).
describe("tmuxSessionIdsFrom", () => {
  it("reads the ids it was given", () => {
    expect(tmuxSessionIdsFrom({ status: 0, stdout: "mt-a\nmt-b\nother\n", stderr: "" })).toEqual(["a", "b"]);
    expect(tmuxSessionIdsFrom({ status: 0, stdout: "mt-a\r\nmt-b\r\nother\r\n", stderr: "" })).toEqual(["a", "b"]);
  });

  it("reads an empty list as an empty list", () => {
    expect(tmuxSessionIdsFrom({ status: 0, stdout: "", stderr: "" })).toEqual([]);
  });

  // The ordinary case on a machine with nothing running: tmux exits non-zero and says so.
  it("reads 'no server running' as nothing held", () => {
    expect(tmuxSessionIdsFrom({ status: 1, stdout: "", stderr: "no server running on /tmp/tmux-501/mulmoterminal\n" })).toEqual([]);
  });

  // How a NAMED socket says the same thing: there is no socket file, so there is no server.
  it("reads a missing socket as nothing held", () => {
    const stderr = "error connecting to /tmp/tmux-501/mulmoterminal (No such file or directory)\n";
    expect(tmuxSessionIdsFrom({ status: 1, stdout: "", stderr })).toEqual([]);
  });

  // The binary missing, the socket unreadable, the call timing out (status null) — tmux did not
  // answer, and "nothing held" would be a claim nobody made.
  it("answers null when tmux could not be asked", () => {
    expect(tmuxSessionIdsFrom({ status: 1, stdout: "", stderr: "tmux: unknown option\n" })).toBeNull();
    expect(tmuxSessionIdsFrom({ status: null, stdout: "", stderr: "" })).toBeNull();
    expect(tmuxSessionIdsFrom({ status: 127, stdout: "", stderr: "command not found\n" })).toBeNull();
  });

  // A tmux client that cannot even load names a missing file too, but it reached no server, which may
  // still hold every session. Only tmux's own line, with its own status, means the socket is absent.
  it.each([
    { status: 127, stderr: "tmux: error while loading shared libraries: libevent_core-2.1.so.7: cannot open shared object file: No such file or directory\n" },
    { status: 1, stderr: "tmux: error while loading shared libraries: libevent_core-2.1.so.7: cannot open shared object file: No such file or directory\n" },
    { status: 127, stderr: "error connecting to /tmp/tmux-501/mulmoterminal (No such file or directory)\n" },
    { status: 2, stderr: "no server running on /tmp/tmux-501/mulmoterminal\n" },
    { status: 1, stderr: "sh: /opt/tmux/bin/tmux: No such file or directory\n" },
  ])("answers null for a failure that only mentions a missing file: $stderr ($status)", (result) => {
    expect(tmuxSessionIdsFrom({ ...result, stdout: "" })).toBeNull();
    expect(tmuxHoldsNothing(result)).toBe(false);
  });

  // A socket that EXISTS and cannot be read is the indeterminate case, whatever the prefix says.
  // Reading it as empty retires every filed chat on a machine whose tmux is simply not ours to
  // talk to (Codex, PR #2016).
  it("answers null when the socket is there but refuses", () => {
    expect(tmuxSessionIdsFrom({ status: 1, stdout: "", stderr: "error connecting to /tmp/tmux-501/mulmoterminal (Permission denied)\n" })).toBeNull();
    expect(tmuxSessionIdsFrom({ status: 1, stdout: "", stderr: "error connecting to /tmp/tmux-501/mulmoterminal (Connection refused)\n" })).toBeNull();
  });
});

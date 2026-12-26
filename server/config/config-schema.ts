// Single source of truth for MulmoTerminal's config DSL (the per-dir `.mulmoterminal.json`
// and the global `~/.mulmoterminal/config.json`). Schemas here drive three things: the
// TypeScript types (`z.infer`), runtime validation, and the JSON Schema shipped with the
// config skill (`dirConfigJsonSchema`). Keeping shape/type/JSON-Schema in one place stops the
// drift that hand-written sanitizers + a separately-authored schema doc would suffer.
//
// Two behaviours deliberately live OUTSIDE these schemas:
//   1. Lenient array normalization (dedup/cap/payload-matching for buttons/chips) stays as the
//      imperative loaders in header-config.ts — a zod transform replicating it reads worse, not
//      better, and the goal is ease of handling.
//   2. The `sound` path confinement (a filesystem realpath check) stays in dir-config.ts — it
//      touches the disk, which does not belong in a pure schema.
import path from "node:path";
import { DIR_BACKGROUND_FITS } from "../../common/dirBackground.js";
import { z } from "zod";
import { releaseSchema } from "./release-schema.js";
import { reviewSchema } from "./review-schema.js";
// Shared with the client dir-config parser so the two can't drift — see common/themeColors.ts.
import { THEME_COLOR_KEYS, PALETTE_COLOR_RE } from "../../common/themeColors.js";
import { THEME_IDS } from "../../common/themeIds.js";
import { CUSTOM_THEME_ID_RE, THEME_VAR_KEYS, isBuiltinThemeId } from "../../common/themeVars.js";
import { isUsableModelId, isUsableProviderId } from "../../common/modelIds.js";
import { normalizeFontSize, TERMINAL_FONT_SIZE_MAX, TERMINAL_FONT_SIZE_MIN } from "../../common/terminalFontSize.js";
import { normalizeFontFamily, TERMINAL_FONT_FAMILY_MAX_CHARS, TERMINAL_FONT_FAMILY_SAFE_RE } from "../../common/terminalFontFamily.js";
import { normalizeOrderPriority } from "../../common/orderPriority.js";
import { SESSION_AGENTS } from "../../common/sessionAgent.js";
import { NOTIFY_KINDS } from "../../common/notifyKinds.js";
import { DIR_ICON_MAX_CHARS } from "../../common/dirIcon.js";
import { HEADER_STATUS_KEYS, HEADER_STATUS_TINTS, sanitizeHeaderStatusColors, sanitizeHeaderStatusTint } from "../../common/headerStatusColors.js";
import type { QuickCommand } from "../../common/quickCommands.js";
import { isRecord } from "../../common/isRecord.js";
import type { DirConfigKey } from "../../common/dirConfigSource.js";
import { HEADER_ACTIONS } from "../../common/headerActions.js";
import {
  ENV_NAME_RE,
  MAX_PORT_BASE,
  MAX_SLUG_CHARS,
  MAX_WORKTREE_ENV_VARS,
  MIN_PORT,
  type WorktreeEnvSpec,
  type WorktreeEnvVar,
} from "../../common/worktreeEnv.js";
import { CUSTOM_AGENT_KINDS, type CustomAgent } from "../../common/customAgents.js";
import { ACCOUNT_AGENTS, type AgentAccount } from "../../common/agentAccounts.js";
import { MAX_HEADER_CHIPS } from "../../common/headerChips.js";
import { MAX_HEADER_BUTTONS } from "../../common/headerButtonEntries.js";
import { VIEW_TARGETS } from "../../common/viewTargets.js";
import { MAX_MOBILE_FILE_DIRS, MOBILE_FILE_EXTENSION_PATTERN, normalizeMobileFileExtensions } from "../../common/mobileFiles.js";

// ---- shared constants ---------------------------------------------------------------------

export const RUN_TYPES = ["shell", "input", "open", "action"] as const;
export const BUILTIN_CHIPS = ["dir", "git", "work", "ctx", "usage", "status", "diff", "tools", "env", "peer"] as const;

export const NAME_MAX_CHARS = 40;
// Runtime caps (sanitizeButtons / sanitizeChips truncate past these), mirrored by the JSON Schema
// so the skill can't emit a config whose tail is silently dropped at load time.
export const MAX_BUTTONS = MAX_HEADER_BUTTONS;
export const MAX_CHIPS = MAX_HEADER_CHIPS;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

// ---- primitives ---------------------------------------------------------------------------

// NOT `z.enum(THEME_IDS)` any more (#996): a directory may pin a theme the user defined in
// `themes`, whose id this schema cannot know. The shape is still checked, so a value can be an
// attribute and a filename; whether it RESOLVES is decided at paint time, where a missing theme
// is reported instead of silently falling back (useTheme.ts).
export const themeIdSchema = z.string().regex(CUSTOM_THEME_ID_RE);
export const viewTargetSchema = z.enum(VIEW_TARGETS);
// What a `run: "action"` button acts on: the CELL it sits in, not the directory or the session's
// text. Its own list rather than another `run` type per action, because `run` says how a button
// acts (type into the session / run a command / open something / act on this cell) — one run type
// per action name would spend the vocabulary on the first two entries.
export const actionTargetSchema = z.enum(HEADER_ACTIONS);
export const runTypeSchema = z.enum(RUN_TYPES);
export const builtinChipSchema = z.enum(BUILTIN_CHIPS);

export type ThemeId = z.infer<typeof themeIdSchema>;
export type ViewTarget = z.infer<typeof viewTargetSchema>;
export type ActionTarget = z.infer<typeof actionTargetSchema>;
export type RunType = z.infer<typeof runTypeSchema>;
export type BuiltinChip = z.infer<typeof builtinChipSchema>;

// A #rrggbb color, trimmed and lowercased. Strict (throws on mismatch) — the lenient per-field
// wrappers below add the "invalid → null" behaviour the loaders want.
const hexColor = z
  .string()
  .trim()
  .regex(HEX_COLOR_RE)
  .transform((s) => s.toLowerCase());
const paletteColor = z
  .string()
  .trim()
  .regex(PALETTE_COLOR_RE)
  .transform((s) => s.toLowerCase());

// ---- DSL item schemas (the writable shapes) -----------------------------------------------

const openTargetShape = {
  url: z.string().optional(),
  reveal: z.string().optional(),
  files: z.string().optional(),
  view: viewTargetSchema.optional(),
  // A directory: open a NEW terminal cell there, running the OS default shell ($SHELL).
  terminal: z.string().optional(),
  // Open the current branch's PR in the browser. The button is hidden when no open PR exists.
  pr: z.boolean().optional(),
  // No target string: open the OS file dialog and insert the chosen path(s) into the session.
  pickFile: z.boolean().optional(),
};
export const openTargetSchema = z.object(openTargetShape);
export type OpenTarget = z.infer<typeof openTargetSchema>;

export const headerButtonSchema = z.object({
  id: z.string(),
  emoji: z.string().optional(),
  icon: z.string().optional(),
  label: z.string(),
  run: runTypeSchema,
  cmd: z.string().optional(),
  text: z.string().optional(),
  open: openTargetSchema.optional(),
  action: actionTargetSchema.optional(),
  when: z.string().optional(),
  order: z.number().optional(),
});
export type HeaderButton = z.infer<typeof headerButtonSchema>;

// A folder: one row-2 icon opening a menu of ordinary buttons. One level only — `items` holds
// buttons, never folders — and it has no `run` of its own, because pressing it only opens the menu.
export const headerFolderSchema = z.object({
  id: z.string(),
  emoji: z.string().optional(),
  icon: z.string().optional(),
  label: z.string(),
  items: z.array(headerButtonSchema),
  when: z.string().optional(),
  order: z.number().optional(),
});
export type HeaderFolder = z.infer<typeof headerFolderSchema>;
// What a `buttons` list holds.
export type HeaderEntry = HeaderButton | HeaderFolder;
export const isHeaderFolder = (entry: HeaderEntry): entry is HeaderFolder => "items" in entry;

export const customChipSchema = z.object({ label: z.string(), text: z.string(), when: z.string().optional() });
export const headerChipSchema = z.union([z.string(), customChipSchema]);
export type HeaderChip = z.infer<typeof headerChipSchema>;

// ---- global config item schemas -----------------------------------------------------------

// A directory the launch form offers as a working-directory suggestion (most-recent first).
export const cwdPresetSchema = z.object({ label: z.string(), path: z.string() });
export type CwdPreset = z.infer<typeof cwdPresetSchema>;

// A named program a grid cell can launch instead of Claude (a plain shell, codex, any
// interactive command). `command` runs on the user's own machine as a persistent PTY.
export const launcherSchema = z.object({ label: z.string(), command: z.string() });
export type Launcher = z.infer<typeof launcherSchema>;

// A CUSTOM AGENT — the user's own way of starting Claude Code, offered in the Agent Picker
// (common/customAgents.ts, which is where the difference from a launcher is written out).
// Claude Code's argv is APPENDED to `command`, so this is a real agent session, not a chip.
//
// `satisfies` pins the schema to the shared interface: the browser reads the same rows off
// GET /api/config, so a field added to one alone would not reach the other.
export const customAgentSchema = z.object({
  id: z.string(),
  label: z.string(),
  // WHICH agent it launches as — whose arguments get appended. Declared, never inferred from the
  // command text (common/customAgents.ts).
  agent: z.enum(CUSTOM_AGENT_KINDS),
  command: z.string(),
}) satisfies z.ZodType<CustomAgent>;

// An ACCOUNT — a second login for claude or codex, kept in its own config home
// (common/agentAccounts.ts). Pinned to the shared interface for the same reason as above.
export const accountSchema = z.object({
  id: z.string(),
  label: z.string(),
  agent: z.enum(ACCOUNT_AGENTS),
  home: z.string(),
}) satisfies z.ZodType<AgentAccount>;

// Validation for common/quickCommands.ts's QuickCommand, which the settings UI edits and so
// cannot live here. `satisfies` is what keeps the two from drifting: widen the schema without
// widening the interface and this stops compiling.
export const quickCommandSchema = z.object({
  label: z.string(),
  text: z.string(),
  agents: z.array(z.enum(SESSION_AGENTS)).optional(),
}) satisfies z.ZodType<QuickCommand>;

// A colour scheme the user defined (#996), offered in Settings next to the built-ins.
//
// The values land in CSS custom properties, so `paletteColor` is doing security work here, not
// just tidiness: a value that escaped the hex shape would be injected into a style declaration.
//
// `extends` is optional. With it, `colors` is a diff over that built-in; without it, the client
// requires the full THEME_VAR_KEYS set before painting (resolveThemeVars) — a half-applied theme
// would otherwise inherit the rest from whatever was on the element before.
export const customThemeSchema = z
  .object({
    id: z
      .string()
      .regex(CUSTOM_THEME_ID_RE)
      .refine((id) => !isBuiltinThemeId(id), {
        message: "id shadows a built-in theme",
      }),
    label: z.string().trim().min(1).max(NAME_MAX_CHARS),
    extends: z.enum(THEME_IDS).optional(),
    colors: z.partialRecord(z.enum(THEME_VAR_KEYS), paletteColor),
    // The canvas colours `colors` cannot reach — the cursor pair above all (#2097). The same key
    // set a directory's `colors` block takes, so one palette vocabulary covers both scopes, and
    // the same `paletteColor`: these end up as xterm ITheme values rather than in CSS, but a
    // second, looser shape for the same colours is how one of them stops being checked.
    term: z.partialRecord(z.enum(THEME_COLOR_KEYS), paletteColor).optional(),
  })
  // Enforced HERE, not only where it is painted (Codex review on #996): an incomplete theme with
  // no base cannot be resolved, so keeping it puts an entry in the picker that silently falls
  // back to the default when chosen — and reports "not defined" about a theme that plainly is.
  // Dropping it at the boundary keeps the offer and the outcome the same thing.
  .refine((theme) => theme.extends !== undefined || THEME_VAR_KEYS.every((key) => theme.colors[key]), {
    message: "a theme with no `extends` must set every colour",
  });
export type CustomTheme = z.infer<typeof customThemeSchema>;

// A user-added HTTP MCP server for the single-view session. `id` becomes the server name in
// --mcp-config (and the `mcp__<id>__*` tool prefix), `url` its streamable-HTTP endpoint.
export const userMcpServerSchema = z.object({ id: z.string(), url: z.string() });
export type UserMcpServer = z.infer<typeof userMcpServerSchema>;

// ---- lenient per-dir field parsers (missing / malformed → null, never throw) --------------
// `.parse` on these is safe because the terminal `.catch(null)` swallows every failure.

export const dirColorField = hexColor.nullable().catch(null);
export const dirThemeField = themeIdSchema.nullable().catch(null);
// Per-status header colours, and whether a status recolours the header at all. The rules live in
// common/ because the browser applies them and this file only has to let them through — a second
// copy here is how a config the server accepts starts painting something else.
export const dirHeaderStatusColorsField = z
  .unknown()
  .transform((value) => {
    const colors = sanitizeHeaderStatusColors(value);
    return Object.keys(colors).length ? colors : null;
  })
  .nullable()
  .catch(null);
export const dirHeaderStatusTintField = z
  .unknown()
  .transform((value) => sanitizeHeaderStatusTint(value))
  .nullable()
  .catch(null);
// Clamped, not range-checked: normalizeFontSize keeps an out-of-range number at the nearest
// usable size instead of discarding it, so `fontSize: 99` reads as "as big as allowed" rather
// than silently falling back to the global size. writableDirConfigSchema below is the strict
// one, so an out-of-range value is still reported where it can be fixed — at authoring time.
// Not clamped like the font size: every integer is a usable rank, so there is nothing to pull
// back into range. Anything else (a fraction, a string, absent) becomes null, which the grid
// reads as "unset" and sorts last. Shares normalizeOrderPriority with the client's own parser
// so the two boundaries can't disagree about what a rank is.
export const dirOrderPriorityField = z
  .unknown()
  .transform((value) => normalizeOrderPriority(value))
  .nullable()
  .catch(null);

export const dirFontSizeField = z
  .unknown()
  .transform((value) => normalizeFontSize(value))
  .nullable()
  .catch(null);
// Rejected as a whole rather than clamped, unlike the size above: a stack is one intent, so
// keeping the half of it that parsed would render in a font the author never named.
export const dirFontFamilyField = z
  .unknown()
  .transform((value) => normalizeFontFamily(value))
  .nullable()
  .catch(null);
export const dirNameField = z
  .string()
  .trim()
  .min(1)
  .transform((s) => s.slice(0, NAME_MAX_CHARS))
  .nullable()
  .catch(null);

// Keep only known ITheme keys whose value is a valid palette color; null when nothing valid
// remains, so an empty/garbage block behaves like "unset".
export const dirColorsField = z
  .record(z.string(), z.unknown())
  .transform((obj) => {
    const out: Record<string, string> = {};
    for (const key of THEME_COLOR_KEYS) {
      const parsed = paletteColor.safeParse(obj[key]);
      if (parsed.success) out[key] = parsed.data;
    }
    return Object.keys(out).length ? out : null;
  })
  .nullable()
  .catch(null);

// A provider id the launch path will actually accept. Enforced here too, so the picker can
// never offer an id that the ws query drops on the way to the spawn — a dropped provider
// whose model survives would start the session on Anthropic instead.
const providerIdSchema = z.string().trim().refine(isUsableProviderId);

// An Anthropic-compatible backend a directory can point its sessions at (#579). The key
// itself is never stored here — `tokenEnv` names the env var the SERVER reads it from,
// because this config is served over HTTP to the browser and the phone.
export const providerSchema = z.object({
  id: providerIdSchema,
  label: z.string().min(1),
  // No trailing /v1: Claude Code appends /v1/messages itself.
  baseUrl: z.string().min(1),
  tokenEnv: z.string().min(1),
  maxOutputTokens: z.number().int().positive().optional(),
  // Extra model ids to offer in the launch picker, on top of the built-in presets
  // (common/modelPresets.ts). Listed here rather than measured, so the picker shows them
  // without the pass-rate the presets carry. A malformed entry is dropped on its own —
  // one typo must not take the provider's other models with it.
  models: z
    .array(z.unknown())
    .transform((entries) => entries.filter((entry): entry is string => typeof entry === "string" && isUsableModelId(entry.trim())).map((entry) => entry.trim()))
    .catch([])
    .default([]),
});
export type Provider = z.infer<typeof providerSchema>;

// Whether this directory's sessions carry the built-in closing-summary instructions (#1062).
// A tri-state, unlike the global boolean it overrides: null means the key is absent, which is
// what makes "follow the global setting" distinguishable from an explicit `false` here.
export const dirAppendSystemPromptField = z.boolean().nullable().catch(null);

// Which provider/model a directory's sessions run on. Both lenient: a typo must not stop
// the directory's other settings from loading — resolveProvider reports the real problem
// at spawn time, where the user sees it.
export const dirProviderField = z.string().trim().min(1).nullable().catch(null);
export const dirModelField = z.string().trim().min(1).nullable().catch(null);

// A per-dir allowlist for the header Skill menu: which skill slugs to show, in this
// order. Trimmed, deduped, capped. null when unset/garbage/empty — which means
// "no filter, show every discovered skill" (absent config == show all).
export const MAX_SKILL_FILTER = 100;
export const dirSkillsField = z
  .array(z.string())
  .transform((arr) => {
    const cleaned = [...new Set(arr.map((s) => s.trim()).filter(Boolean))].slice(0, MAX_SKILL_FILTER);
    return cleaned.length ? cleaned : null;
  })
  .nullable()
  .catch(null);

// The decks this directory offers in the header's Mulmo menu (#1948): paths relative to the file,
// each naming a mulmoScript kept inside the repository. Declared rather than discovered, because
// searching a workspace for anything that parses as a deck finds mostly other repositories' test
// fixtures — measured at 217 of 250 in one real workspace. Trimmed, deduped, capped; null when
// unset, which means "only the workspace's own stories directory".
export const MAX_DECK_DECLARATIONS = 50;
export const dirDecksField = z
  .array(z.string())
  .transform((arr) => {
    const cleaned = [...new Set(arr.map((s) => s.trim()).filter(Boolean))].slice(0, MAX_DECK_DECLARATIONS);
    return cleaned.length ? cleaned : null;
  })
  .nullable()
  .catch(null);

// What the phone may see of this directory (#2911): directories relative to the file, and the
// extensions inside them. Declared rather than discovered, like `decks`, and narrowed to the
// host's allowlist here; the directories are resolved and contained by dir-config.ts. Null when
// either list ends up empty, which leaves the project invisible to the phone.
export const dirMobileFilesField = z
  .object({ dirs: z.array(z.string()), extensions: z.array(z.string()) })
  .transform(({ dirs, extensions }) => {
    const cleanedDirs = [...new Set(dirs.map((d) => d.trim()).filter(Boolean))].slice(0, MAX_MOBILE_FILE_DIRS);
    const cleanedExtensions = normalizeMobileFileExtensions(extensions);
    return cleanedDirs.length && cleanedExtensions.length ? { dirs: cleanedDirs, extensions: cleanedExtensions } : null;
  })
  .nullable()
  .catch(null);

// Where a project's results land (#4052): the header's Outputs menu lists the newest files in them.
// Relative entries resolve against the directory holding the config. Unlike `addDirs` the directory
// itself is kept (`"."` lists the project's top level). Nothing is checked on disk here: a folder the
// first render has not created yet is still declared — the menu stays to ask again, and the listing
// reads a missing folder as empty. Only the first MAX_OUTPUT_DIRS entries count; a hand-written file
// has no schema cap.
export const MAX_OUTPUT_DIRS = 16;
export function resolveOutputDirs(input: unknown, base: string): string[] | null {
  return resolveDirEntries(Array.isArray(input) ? input.slice(0, MAX_OUTPUT_DIRS) : input, base, () => true, MAX_OUTPUT_DIRS);
}

// Extra directories a session may read/edit — Claude Code's `--add-dir` (#908), the
// terminal-side answer to opening several folders in one VS Code workspace. Relative
// entries resolve against the directory holding the config, which is what a reader of
// `"../shared-lib"` means; a managed worktree runs from elsewhere and must not silently
// point somewhere else. A path that does not exist is dropped HERE rather than passed on:
// the flag would otherwise look applied while the agent sees nothing.
export const MAX_ADD_DIRS = 16;
export function resolveAddDirs(input: unknown, base: string, exists: (p: string) => boolean): string[] | null {
  // The workspace itself is already the session's cwd — listing it again would add a duplicate
  // container mount and grant nothing.
  return resolveDirEntries(input, base, (dir) => dir !== path.resolve(base) && exists(dir), MAX_ADD_DIRS);
}

/** A config's list of directories, each made absolute against `base` and kept when `keep` says so.
 *  `keep` touches the disk, so it can throw (EACCES, or the path vanishing between the check and the
 *  stat). This runs inside loadDirConfig's outer try, where a throw costs the WHOLE directory config
 *  over one unreadable entry: a failure here means "drop this entry", never "drop everything". */
function resolveDirEntries(input: unknown, base: string, keep: (dir: string) => boolean, max: number): string[] | null {
  if (!Array.isArray(input)) return null;
  const resolved = input
    .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
    .map((entry) => path.resolve(base, entry.trim()))
    .filter((dir) => {
      try {
        return keep(dir);
      } catch {
        return false;
      }
    });
  const unique = [...new Set(resolved)].slice(0, max);
  return unique.length ? unique : null;
}

// What a directory wants handed out uniquely per working tree (#1367): the port its dev server
// binds, the database name its migrations touch. The DECLARATION only — which variables and what
// kind of value each takes. What each tree actually gets is reserved in config/worktree/worktree-env.ts.
//
// A port names its `base` rather than a range, because the number a project already uses is the
// one its README, its proxy config and its bookmarks say. The trees spread upward from it.
const worktreeEnvVarSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("port"), base: z.number().int().min(MIN_PORT).max(MAX_PORT_BASE) }),
  z.object({ kind: z.literal("slug"), prefix: z.string().max(MAX_SLUG_CHARS).optional() }),
]);
export const worktreeEnvSchema = z
  .record(z.string().regex(ENV_NAME_RE), worktreeEnvVarSchema)
  // The cap the LOADER applies (it slices at MAX_WORKTREE_ENV_VARS), mirrored here for the reason
  // the buttons / chips / skills ones are: a config the shipped JSON Schema calls valid must not
  // have its tail silently dropped at load time. Both halves are needed — `check` is what refuses
  // it, `meta` is what reaches the JSON Schema, since z.toJSONSchema cannot see a check.
  .check((ctx) => {
    if (Object.keys(ctx.value).length > MAX_WORKTREE_ENV_VARS) {
      ctx.issues.push({ code: "custom", message: `worktreeEnv holds at most ${MAX_WORKTREE_ENV_VARS} variables`, input: ctx.value });
    }
  })
  .meta({ maxProperties: MAX_WORKTREE_ENV_VARS });

// The lenient loader: one malformed variable is dropped on its own, so a typo in `API_PORT`
// cannot take a working `PORT` down with it — the same treatment `providers.models` gets, and for
// the same reason (the other entries are still exactly what the author meant).
export const dirWorktreeEnvField = z
  .unknown()
  .transform((raw): WorktreeEnvSpec | null => {
    if (!isRecord(raw)) return null;
    const spec: WorktreeEnvSpec = {};
    // The cap counts what SURVIVED, not what was written: slicing first would let one malformed
    // entry among the first sixteen consume a slot and push a perfectly good seventeenth
    // declaration out, leaving a variable the file plainly sets unset (CodeRabbit review on
    // #1367). The same reason each entry is dropped on its own rather than failing the block.
    for (const [name, value] of Object.entries(raw)) {
      if (Object.keys(spec).length >= MAX_WORKTREE_ENV_VARS) break;
      if (!ENV_NAME_RE.test(name)) continue;
      const parsed = worktreeEnvVarSchema.safeParse(value);
      if (parsed.success) spec[name] = parsed.data satisfies WorktreeEnvVar;
    }
    return Object.keys(spec).length ? spec : null;
  })
  .nullable()
  .catch(null);

// ---- JSON Schema for the config skill -----------------------------------------------------
// The WRITABLE per-dir shape (what a user types into `.mulmoterminal.json`), described strictly
// so the skill can validate its output and drive structured generation. Distinct from the
// lenient loader above, which tolerates junk; this documents the correct shape.
//
// Buttons/chips are STRICTER here than the flat item schemas used for types: the JSON Schema must
// match what the runtime loader actually accepts, or the skill could emit a "valid" config that
// sanitization silently drops (a no-op the user reads as success).

// The runtime keeps only trimmed, non-empty strings (`str()` in header-config.ts), so a
// whitespace-only value is dropped at load time. Reject it here too, or the skill can emit a
// schema-valid button that silently vanishes.
const nonEmptyText = z.string().min(1).regex(/\S/);

const writableOpenTargetShape = {
  url: nonEmptyText.optional(),
  reveal: nonEmptyText.optional(),
  files: nonEmptyText.optional(),
  view: viewTargetSchema.optional(),
  terminal: nonEmptyText.optional(),
  pr: z.literal(true).optional(),
  pickFile: z.literal(true).optional(),
};

// `open` requires at least one target (url/reveal/files/view/terminal/pr/pickFile), mirroring sanitizeOpen.
const writableOpenTargetSchema = z.union([
  z.object({ ...writableOpenTargetShape, url: nonEmptyText }),
  z.object({ ...writableOpenTargetShape, reveal: nonEmptyText }),
  z.object({ ...writableOpenTargetShape, files: nonEmptyText }),
  z.object({ ...writableOpenTargetShape, view: viewTargetSchema }),
  z.object({ ...writableOpenTargetShape, terminal: nonEmptyText }),
  z.object({ ...writableOpenTargetShape, pr: z.literal(true) }),
  z.object({ ...writableOpenTargetShape, pickFile: z.literal(true) }),
]);

const commonButtonFields = {
  id: nonEmptyText,
  label: nonEmptyText,
  emoji: nonEmptyText.optional(),
  icon: nonEmptyText.optional(),
  when: nonEmptyText.optional(),
  order: z.number().optional(),
};

// Run-discriminated: each run type requires the payload the runtime needs (shell→cmd, input→text,
// open→open, action→action), so the schema matches live acceptance instead of accepting no-op
// buttons. A run type missing here is worse than an unvalidated one: the generated
// dir-config.schema.json is what the config skills author against, so it would report a button the
// runtime accepts as invalid (CodeRabbit on #1920).
const writableHeaderButtonSchema = z.discriminatedUnion("run", [
  z.object({ ...commonButtonFields, run: z.literal("shell"), cmd: nonEmptyText }),
  z.object({ ...commonButtonFields, run: z.literal("input"), text: nonEmptyText }),
  z.object({ ...commonButtonFields, run: z.literal("open"), open: writableOpenTargetSchema }),
  z.object({ ...commonButtonFields, run: z.literal("action"), action: actionTargetSchema }),
]);

// A folder: the common fields and `items`, no `run`. Its children are plain buttons, so nesting is
// unwritable here as it is unloadable at runtime (sanitizeFolder drops a child with no `run`).
const writableHeaderFolderSchema = z.object({
  ...commonButtonFields,
  items: z.array(writableHeaderButtonSchema).min(1).max(MAX_BUTTONS),
});
const writableHeaderEntrySchema = z.union([writableHeaderButtonSchema, writableHeaderFolderSchema]);

// A builtin chip id (the runtime drops any other string), or a custom chip whose label/text the
// runtime likewise requires to be non-empty.
const writableCustomChipSchema = z.object({ label: nonEmptyText, text: nonEmptyText, when: nonEmptyText.optional() });
const writableHeaderChipSchema = z.union([builtinChipSchema, writableCustomChipSchema]);

// A status may be given one colour or two. The bare string is the common case — recolour the
// background and let the ink be derived — and accepting it here keeps the authoring form the same
// shape the runtime already takes (sanitizeHeaderStatusColors).
//
// partialRecord for the reason `colors` below states: z.record over an enum marks every key
// required in the generated JSON Schema, which would reject a config that recolours only `working`.
// "One of the two colours is required" as a union of two shapes rather than a `.refine` on one:
// z.toJSONSchema DROPS a refine (the `fontFamily` comment below is the same trap), so the shipped
// dir-config.schema.json would have accepted `"working": {}` — an entry that says nothing, which
// the runtime then ignores. Written this way the requirement survives into the schema, and a typo
// is reported at authoring time, where it can be fixed.
const statusHex = z.string().regex(HEX_COLOR_RE);
const writableHeaderStatusColorsSchema = z.partialRecord(
  z.enum(HEADER_STATUS_KEYS),
  z.union([statusHex, z.object({ background: statusHex, text: statusHex.optional() }), z.object({ background: statusHex.optional(), text: statusHex })]),
);

const writableDirConfigSchema = z.object({
  name: nonEmptyText.max(NAME_MAX_CHARS).optional(),
  // The IMAGE marking this directory's cells (#1421) — a path relative to this file's own
  // directory, an http(s) URL, or a data: image. NOT the Material Symbols name a header button
  // takes under the same key: this one is a picture the project ships, that one is a glyph id.
  //
  // `false` means "no icon here" and, unlike omitting the key, stops MulmoTerminal looking for
  // the favicon the repository already ships (#1428).
  icon: z.union([nonEmptyText.max(DIR_ICON_MAX_CHARS), z.literal(false)]).optional(),
  // A picture drawn faintly behind this directory's terminals: a path relative to this file, an
  // http(s) URL or a data: image — alone, or with how strongly and how it fills the cell.
  backgroundImage: z
    .union([
      nonEmptyText.max(DIR_ICON_MAX_CHARS),
      z.object({
        image: nonEmptyText.max(DIR_ICON_MAX_CHARS),
        opacity: z.number().gt(0).max(1).optional(),
        fit: z.enum(DIR_BACKGROUND_FITS).optional(),
      }),
    ])
    .optional(),
  badgeColor: z.string().regex(HEX_COLOR_RE).optional(),
  headerColor: z.string().regex(HEX_COLOR_RE).optional(),
  headerTextColor: z.string().regex(HEX_COLOR_RE).optional(),
  headerStatusColors: writableHeaderStatusColorsSchema.optional(),
  headerStatusTint: z.enum(HEADER_STATUS_TINTS).optional(),
  cellColor: z.string().regex(HEX_COLOR_RE).optional(),
  cellBorderColor: z.string().regex(HEX_COLOR_RE).optional(),
  dotColor: z.string().regex(HEX_COLOR_RE).optional(),
  buttonColor: z.string().regex(HEX_COLOR_RE).optional(),
  theme: themeIdSchema.optional(),
  // partialRecord, NOT record: zod v4's z.record over an enum key is EXHAUSTIVE — its JSON
  // Schema marks every one of the ~23 palette keys `required`, so the shipped
  // dir-config.schema.json rejects the common `colors: { background: … }` (the skill sets
  // one color) with 22 missing-key errors. partialRecord keeps the same runtime key + value
  // validation but leaves the keys optional in the generated schema.
  colors: z.partialRecord(z.enum(THEME_COLOR_KEYS), z.string().regex(PALETTE_COLOR_RE)).optional(),
  // xterm font size in px for this directory's terminals. Omit to follow the Settings value.
  fontSize: z.number().int().min(TERMINAL_FONT_SIZE_MIN).max(TERMINAL_FONT_SIZE_MAX).optional(),
  // CSS font-family stack for this directory's terminals. Omit to follow the global config.
  // The pattern is the portable subset of the real rule — z.toJSONSchema drops a `.refine`, so
  // an exact check here would vanish from the shipped schema; normalizeFontFamily is the rule.
  fontFamily: z.string().min(1).max(TERMINAL_FONT_FAMILY_MAX_CHARS).regex(TERMINAL_FONT_FAMILY_SAFE_RE).optional(),
  // Rank in the grid's "priority" sort mode, ascending. Omit to sort after everything that sets it.
  orderPriority: z.number().int().optional(),
  sound: nonEmptyText.optional(),
  // Per-notification-kind sound, overriding `sound` for that kind. Each value, like `sound`'s, is
  // either `preset:<id>` or a path relative to this directory. partialRecord for
  // the same reason `colors` uses it: z.record over an enum marks every key required in the
  // generated JSON Schema, which would reject the usual one-or-two-kind object.
  sounds: z.partialRecord(z.enum(NOTIFY_KINDS), nonEmptyText).optional(),
  buttons: z.array(writableHeaderEntrySchema).max(MAX_BUTTONS).optional(),
  chips: z.array(writableHeaderChipSchema).max(MAX_CHIPS).optional(),
  // Listed in the command palette only, never in the header (#2465). Written like `buttons`.
  commands: z.array(writableHeaderEntrySchema).max(MAX_BUTTONS).optional(),
  // Header Skill-menu allowlist: show only these skill slugs, in this order. Omit to show all.
  skills: z.array(nonEmptyText).max(MAX_SKILL_FILTER).optional(),
  // Header Mulmo-menu decks: paths, relative to this file, of mulmoScripts kept in this
  // repository. The workspace's own `artifacts/stories` is always offered; this adds to it.
  decks: z.array(nonEmptyText).max(MAX_DECK_DECLARATIONS).optional(),
  // Directories (relative to this file, or absolute) whose newest files the header's Outputs menu lists (#4052).
  outputs: z.array(nonEmptyText).max(MAX_OUTPUT_DIRS).optional(),
  // Directories (relative to this file) and extensions the phone may list and open (#2911).
  mobileFiles: z
    .object({
      dirs: z.array(nonEmptyText).min(1).max(MAX_MOBILE_FILE_DIRS),
      extensions: z.array(z.string().regex(MOBILE_FILE_EXTENSION_PATTERN)).min(1),
    })
    .optional(),
  // Which backend this directory's sessions run on (#579). `provider` names an entry in the
  // global config's `providers`; `model` alone picks a different model on Anthropic itself.
  provider: nonEmptyText.optional(),
  model: nonEmptyText.optional(),
  // Extra directories this dir's sessions may read/edit — Claude Code's `--add-dir` (#908).
  // Relative entries resolve against this file's own directory. Claude only; codex has no
  // equivalent flag and ignores the key.
  addDirs: z.array(nonEmptyText).max(MAX_ADD_DIRS).optional(),
  // Whether this directory's sessions carry the built-in closing-summary instructions (#1062).
  // Omit to follow `appendSystemPrompt` in the global config, which defaults to on.
  appendSystemPrompt: z.boolean().optional(),
  // Values every working tree of this project needs its OWN of (#1367) — a dev server's port, a
  // database name. Each tree (the checkout itself and every managed worktree) is reserved a
  // distinct value, exported into its terminals. Omit and nothing is set, as before.
  worktreeEnv: worktreeEnvSchema.optional(),
  // How this repository wants its changes reviewed (#3407): the reviewer agent, the round cap and
  // the LGTMs a head needs. Read by the reviewSettings tool; omit and nothing reviews automatically.
  review: reviewSchema.optional(),
  // When its next release is prepared by itself (#4365). Omit and none is.
  release: releaseSchema.optional(),
});

/** Whether `value` is one the file may hold under `key` — the same rule the Files pane's editor marks. */
export function isWritableDirConfigValue(key: DirConfigKey, value: unknown): boolean {
  return writableDirConfigSchema.shape[key].safeParse(value).success;
}

export function dirConfigJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(writableDirConfigSchema);
}

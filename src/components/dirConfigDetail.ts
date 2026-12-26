import { isRecord } from "../../common/isRecord";
import { DIR_ICON_ROUTE } from "../../common/dirIcon";
import { DIR_BACKGROUND_ROUTE, parsePublicDirBackground, type PublicDirBackground } from "../../common/dirBackground";
import { EMPTY_DIR_CONFIG_SOURCE, type DirConfigSource } from "../../common/dirConfigSource";
import { HEADER_STATUS_KEYS } from "../../common/headerStatusColors";
import { presetLabel } from "./presets";

// The settings modal's read-only view of one directory's `.mulmoterminal.json`, built off
// /api/dir-config-detail. Kept out of the component so the wire parsing and the wording of
// every row can be tested without mounting anything.

export interface DirConfigRow {
  key: string;
  label: string;
  // What the app resolved, as text. A colour row shows its hex here too — the swatch is a
  // second reading of the same value, not a replacement for it.
  value: string;
  // Set only for a row whose value IS a colour, so the component knows to draw a swatch.
  color: string | null;
}

export interface DirConfigDetailView {
  // False when the directory itself is gone — a preset outliving its project. Distinct from
  // "no config file here", which describes a directory that is fine.
  exists: boolean;
  file: string | null;
  // This checkout's own overrides (#1430), when it has any.
  localFile: string | null;
  // The open `repo.json` (#1442), when the repository ships one.
  repoFile: string | null;
  rows: DirConfigRow[];
  source: DirConfigSource;
  // The directory's own values for the keys the Settings form edits (#2722), as written.
  formValues: Record<string, unknown>;
}

// The preview lists directories BY NAME, not in the recent-first order the launch chips use.
// Those are different jobs: the chips answer "where was I working", this one is a reference you
// scan for a directory you already have in mind, and a list that reorders itself as you work is
// the wrong shape for that. `numeric` keeps proj2 above proj10; the path breaks ties, since two
// checkouts of the same repo share a basename.
export function sortDirPathsByName(paths: readonly string[]): string[] {
  const byName = (a: string, b: string) => presetLabel(a).localeCompare(presetLabel(b), undefined, { sensitivity: "base", numeric: true });
  return [...paths].sort((a, b) => byName(a, b) || a.localeCompare(b));
}

// Ordered as the settings read, not as the type declares: what the directory is called, then
// the colours in the order the eye meets them, then the terminal's own settings.
const COLOR_FIELDS: [key: string, label: string][] = [
  ["headerColor", "Header background"],
  ["headerTextColor", "Header text"],
  ["badgeColor", "Name badge"],
  ["cellColor", "Cell background"],
  ["cellBorderColor", "Cell border"],
  ["dotColor", "Status dot"],
  ["buttonColor", "Header buttons"],
];

const asString = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const asNumber = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function colorRows(config: Record<string, unknown>): DirConfigRow[] {
  return COLOR_FIELDS.flatMap(([key, label]) => {
    const color = asString(config[key]);
    return color ? [{ key, label, value: color, color }] : [];
  });
}

// What the header shows once a status takes over the background (#1617). One row per status the
// file named, plus the tint switch — the reader's question here is "which of these did I set", and
// a status the file left alone has no row for the same reason an unset colour above has none.
//
// The row's swatch is the BACKGROUND, falling back to the text colour for an entry that named only
// that: the swatch answers "what will I see", and for a text-only entry the ink is the only part
// of that this file decides.
function headerStatusRows(config: Record<string, unknown>): DirConfigRow[] {
  const colors = isRecord(config.headerStatusColors) ? config.headerStatusColors : {};
  const rows: DirConfigRow[] = HEADER_STATUS_KEYS.flatMap((status) => {
    const entry = colors[status];
    const swatch = isRecord(entry) ? (asString(entry.background) ?? asString(entry.text)) : asString(entry);
    return swatch ? [{ key: "headerStatusColors", label: `Header while ${status}`, value: swatch, color: swatch }] : [];
  });
  const tint = asString(config.headerStatusTint);
  if (tint) rows.push({ key: "headerStatusTint", label: "Status tint", value: tint, color: null });
  return rows;
}

function terminalRows(config: Record<string, unknown>): DirConfigRow[] {
  const rows: DirConfigRow[] = [];
  const theme = asString(config.theme);
  if (theme) rows.push({ key: "theme", label: "Terminal theme", value: theme, color: null });
  // The palette is a map of xterm colour keys; the count is the useful summary, since the
  // individual entries are the terminal's own business rather than the chrome's.
  const palette = isRecord(config.colors) ? Object.keys(config.colors).length : 0;
  if (palette) rows.push({ key: "colors", label: "Palette overrides", value: `${palette} colour${palette === 1 ? "" : "s"}`, color: null });
  const fontSize = asNumber(config.fontSize);
  if (fontSize) rows.push({ key: "fontSize", label: "Font size", value: `${fontSize}px`, color: null });
  const fontFamily = asString(config.fontFamily);
  if (fontFamily) rows.push({ key: "fontFamily", label: "Font family", value: fontFamily, color: null });
  const priority = asNumber(config.orderPriority);
  if (priority !== null) rows.push({ key: "orderPriority", label: "Grid priority", value: String(priority), color: null });
  if (config.hasSound === true) rows.push({ key: "sound", label: "Attention sound", value: "configured", color: null });
  const backgroundImage = parsePublicDirBackground(config.backgroundImage);
  if (backgroundImage) rows.push({ key: "backgroundImage", label: "Background image", value: describeBackground(backgroundImage), color: null });
  return rows;
}

// What the icon row SAYS, rather than the URL it resolved to. Three reasons the raw value is
// wrong here: an inline `data:` image is up to 64 KB of base64 and this panel renders the value
// verbatim; the route URL repeats the directory path the panel already shows; and neither answers
// the question the reader came with, which is "did my icon take effect, and where is it from".
// A remote URL IS the answer for its case, so that one is shown — bounded, since nothing caps it.
const ICON_URL_MAX_CHARS = 80;

function describeIcon(iconUrl: string, autoIcon: string | null): string {
  // Named first, because it is the answer to the question that brings someone here: a picture
  // appeared on a project whose config says nothing about one.
  if (autoIcon) return `${autoIcon} (found automatically)`;
  if (iconUrl.startsWith(DIR_ICON_ROUTE)) return "a file in this directory";
  const inline = /^data:([^;,]+)/.exec(iconUrl);
  if (inline) return `inline image (${inline[1]})`;
  return iconUrl.length > ICON_URL_MAX_CHARS ? `${iconUrl.slice(0, ICON_URL_MAX_CHARS)}…` : iconUrl;
}

const PERCENT = 100;

function describeBackground(background: PublicDirBackground): string {
  const where = background.url.startsWith(DIR_BACKGROUND_ROUTE) ? "a file in this directory" : describeIcon(background.url, null);
  return `${where}, ${Math.round(background.opacity * PERCENT)}% opaque, ${background.fit}`;
}

const stringList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

const summaryRow = (key: string, label: string, summary: unknown): DirConfigRow[] => {
  const value = asString(summary);
  return value ? [{ key, label, value, color: null }] : [];
};

// The settings a running terminal has no use for, which therefore aren't in the per-cell
// config: what the sessions here run on, and what they may reach. Named rather than counted —
// "provider: openrouter" is the answer someone came to this screen for.
function extraRows(extras: Record<string, unknown>): DirConfigRow[] {
  const rows: DirConfigRow[] = [];
  const provider = asString(extras.provider);
  if (provider) rows.push({ key: "provider", label: "Provider", value: provider, color: null });
  const model = asString(extras.model);
  if (model) rows.push({ key: "model", label: "Model", value: model, color: null });
  const skills = stringList(extras.skills);
  if (skills.length) rows.push({ key: "skills", label: "Skill menu", value: skills.join(", "), color: null });
  const decks = stringList(extras.decks);
  if (decks.length) rows.push({ key: "decks", label: "Mulmo menu", value: decks.join(", "), color: null });
  const mobileFileDirs = stringList(extras.mobileFileDirs);
  if (mobileFileDirs.length) {
    const extensions = stringList(extras.mobileFileExtensions).join(", ");
    rows.push({ key: "mobileFiles", label: "Phone files", value: `${mobileFileDirs.join(", ")} (${extensions})`, color: null });
  }
  const addDirs = stringList(extras.addDirs);
  if (addDirs.length) rows.push({ key: "addDirs", label: "Extra directories", value: addDirs.join(", "), color: null });
  const outputs = stringList(extras.outputs);
  if (outputs.length) rows.push({ key: "outputs", label: "Outputs menu", value: outputs.join(", "), color: null });
  // Both booleans are a setting, so the test is the TYPE, not truthiness — `false` is the whole
  // reason someone opens this panel for this key, and a falsy check would hide exactly that.
  if (typeof extras.appendSystemPrompt === "boolean") {
    rows.push({ key: "appendSystemPrompt", label: "Closing summary", value: extras.appendSystemPrompt ? "on" : "off", color: null });
  }
  const buttons = stringList(extras.buttonLabels);
  if (buttons.length) rows.push({ key: "buttons", label: "Header buttons", value: buttons.join(", "), color: null });
  const chips = stringList(extras.chipLabels);
  if (chips.length) rows.push({ key: "chips", label: "Header chips", value: chips.join(", "), color: null });
  const commands = stringList(extras.commandLabels);
  if (commands.length) rows.push({ key: "commands", label: "Palette commands", value: commands.join(", "), color: null });
  const worktreeEnv = stringList(extras.worktreeEnvNames);
  if (worktreeEnv.length) rows.push({ key: "worktreeEnv", label: "Per-worktree env", value: worktreeEnv.join(", "), color: null });
  return [...rows, ...summaryRow("review", "Review", extras.reviewSummary), ...summaryRow("release", "Release", extras.releaseSummary)];
}

// Every row here comes from ONE directory's own file — the server resolves `.mulmoterminal.json`
// alone, with no global config or defaults merged in. That is what makes the file path shown
// above the table the provenance of every value under it.
export function dirConfigRows(config: unknown, extras: unknown = {}): DirConfigRow[] {
  if (!isRecord(config)) return isRecord(extras) ? extraRows(extras) : [];
  const name = asString(config.name);
  const iconUrl = asString(config.iconUrl);
  return [
    ...(name ? [{ key: "name", label: "Name", value: name, color: null }] : []),
    ...(iconUrl ? [{ key: "icon", label: "Icon", value: describeIcon(iconUrl, isRecord(extras) ? asString(extras.autoIcon) : null), color: null }] : []),
    ...colorRows(config),
    ...headerStatusRows(config),
    ...terminalRows(config),
    ...(isRecord(extras) ? extraRows(extras) : []),
  ];
}

export function parseDirConfigDetail(data: unknown): DirConfigDetailView {
  if (!isRecord(data)) return { exists: false, file: null, localFile: null, repoFile: null, rows: [], source: EMPTY_DIR_CONFIG_SOURCE, formValues: {} };
  const source = isRecord(data.source) ? data.source : {};
  return {
    // Absent on the wire is read as "gone" rather than "fine": the only responses without it
    // are the ones this parser already couldn't make sense of.
    exists: data.exists === true,
    file: asString(data.file),
    localFile: asString(data.localFile),
    repoFile: asString(data.repoFile),
    rows: dirConfigRows(data.config, data.extras),
    source: {
      applied: stringList(source.applied),
      ignored: stringList(source.ignored),
      unknown: stringList(source.unknown),
      local: stringList(source.local),
      repo: stringList(source.repo),
    },
    formValues: isRecord(data.formValues) ? data.formValues : {},
  };
}

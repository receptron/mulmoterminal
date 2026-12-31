// Frontend plugin registry. Maps a toolResult's toolName -> the Vue viewComponent
// that renders it, from the two sources the server registry / plugins.json describe:
//   - packages: gui-chat-protocol plugin packages whose /vue entry exports a
//       `plugin` carrying a viewComponent. Shared VERBATIM with MulmoClaude.
//   - local:    in-tree plugins under plugins/<name>/index.ts (REGISTRATION export).
// Mirrors MulmoClaude's src/tools/index.ts getPlugin().
import { defineComponent, h, inject, markRaw, provide, shallowReactive, type Component } from "vue";
import config from "../plugins/plugins.json";
import { plugin as markdownPlugin } from "@mulmoclaude/markdown-plugin/vue";
import { plugin as formPlugin } from "@mulmoclaude/form-plugin/vue";
import { plugin as chartPlugin } from "@mulmoclaude/chart-plugin/vue";
import { plugin as collectionPlugin } from "@mulmoclaude/collection-plugin/vue";
import { plugin as htmlPlugin } from "@mulmoclaude/html-plugin/vue";
import GenerateImagePlugin from "@mulmochat-plugin/generate-image/vue";
import { plugin as mulmoScriptPlugin, MULMOSCRIPT_HOST_ADAPTER_KEY, type MulmoScriptHostAdapter } from "@mulmoclaude/mulmoscript-plugin/vue";
import { plugin as shapeScriptPlugin } from "@gui-chat-plugin/shapescript/vue";
import { plugin as brepPlugin } from "@gui-chat-plugin/brep/vue";
import { plugin as jingleScriptPlugin } from "@gui-chat-plugin/jinglescript/vue";
import { plugin as spreadsheetPlugin } from "@gui-chat-plugin/spreadsheet/vue";
import { AccountingView } from "@mulmoclaude/accounting-plugin/vue";
import { withAccountingHost } from "./composables/accountingUi";
import { PLUGIN_HOST_KEY, wrapWithPluginRuntime } from "./composables/pluginRuntime";
import { withHtmlLinks } from "./components/presentHtmlView";
import CollectionCardView from "./components/CollectionCardView.vue";
import { documentIdentity, filePathIdentity, collectionIdentity } from "./utils/canvasIdentity";
import type { StoryRootDirs } from "./utils/canvasCardPath";
import { CANVAS_CARD_HEIGHT_VAR } from "./composables/useCanvasCardHeight";
import {
  drawnAsIs,
  htmlPageOnHost,
  inlineChartsOnly,
  mulmoScriptMediaPath,
  type MulmoScriptMediaQuery,
  type RemoteCardRule,
} from "./components/remoteCanvasCards";
// Import each package's compiled stylesheet as a STRING (?inline), not as a global
// side-effect. GuiPanel injects it into a per-view Shadow DOM (see PluginFrame),
// which encapsulates the plugin's Tailwind preflight so it can't clobber
// MulmoTerminal's own UI.
import markdownCss from "@mulmoclaude/markdown-plugin/style.css?inline";
import formCss from "@mulmoclaude/form-plugin/style.css?inline";
import chartCss from "@mulmoclaude/chart-plugin/style.css?inline";
import htmlCss from "@mulmoclaude/html-plugin/style.css?inline";
import mulmoScriptCss from "@mulmoclaude/mulmoscript-plugin/style.css?inline";
import shapeScriptCss from "@gui-chat-plugin/shapescript/style.css?inline";
import brepCss from "@gui-chat-plugin/brep/style.css?inline";
import jingleScriptCss from "@gui-chat-plugin/jinglescript/style.css?inline";
import spreadsheetCss from "@gui-chat-plugin/spreadsheet/style.css?inline";
import { collectionShadowCss } from "./collectionShadowCss";
// The accounting package ships its own self-contained Tailwind in style.css (its
// content scan can't reach node_modules), imported as a STRING for shadow-DOM
// injection — same treatment as chart/markdown.
import accountingCss from "@mulmoclaude/accounting-plugin/style.css?inline";
// The @mulmochat-plugin family (generate-image + its peer ui-image) ships incomplete
// CSS — it assumes a Tailwind host. This is MulmoTerminal's Tailwind layer compiled
// against those packages' dists (see src/plugin-tailwind.css), supplying the
// utilities their components use.
import mulmochatPluginCss from "./plugin-tailwind.css?inline";
import { fetchWithTimeout } from "./utils/fetchWithTimeout";
import { MULMOSCRIPT_SCOPE } from "../common/fileChannel";

// Movie/PDF bytes for the mulmoscript View's download / clip-play UI. A plain
// <video src> can't ride the dispatch envelope, so the package asks the host for
// bytes via this adapter capability; the server route realpath-contains the wire
// path (see server/backends/plugins/mulmoscript.ts).
// The download counterpart of dropUpload's own limit, and generous for the same reason: the
// deadline covers the whole TRANSFER — `res.blob()` reads a whole movie, and the helper keeps its
// signal armed past the headers precisely so that read is bounded too. Generous rather than tight
// because aborting mid-body truncates the movie rather than failing the request.
const MEDIA_FETCH_TIMEOUT_MS = 300_000;

async function fetchMulmoMediaBlob(host: string | null, query: MulmoScriptMediaQuery): Promise<Blob> {
  const res = await fetchWithTimeout(mulmoScriptMediaPath(host, query), undefined, MEDIA_FETCH_TIMEOUT_MS);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

// Provide the mulmoscript package's host-adapter injection around its View.
// MulmoTerminal has no per-session generation indicator, so only fetchMediaBlob
// is supplied; chatSessionId degrades gracefully (no session tagging).
export function withMulmoScriptHostAdapter(inner: Component): Component {
  return markRaw(
    defineComponent({
      name: "MulmoScriptHostAdapter",
      inheritAttrs: false,
      setup(_props, { attrs, slots }) {
        const host = inject(PLUGIN_HOST_KEY, () => null);
        const adapter: MulmoScriptHostAdapter = { fetchMediaBlob: (query) => fetchMulmoMediaBlob(host(), query) };
        provide(MULMOSCRIPT_HOST_ADAPTER_KEY, adapter);
        return () => h(inner, attrs, slots);
      },
    }),
  );
}

// gui-chat-protocol types `viewComponent` as OPTIONAL (vue.d.ts) — a plugin may ship a tool with
// no Vue view at all. Every package registered below is one whose view is the whole reason it is
// registered, so a missing one is a packaging error, and this says which package rather than
// storing `undefined` and leaving the Canvas holding a tool it cannot draw.
//
// DELIBERATE DIVERGENCE from MulmoClaude, which treats an absent view as normal: it declares the
// field optional in its own runtimeLoader and guards at the render site (`v-if="...?.viewComponent"`).
// It has to — it loads plugins the USER installed at runtime, so a view-less one is a condition, not
// a defect. Here the packages are pinned npm deps that Vite bundles at build time, so absence cannot
// vary per user, and GuiPanel renders them through `getPlugin(...)!` without a guard. Failing at
// registration with the package name beats crashing later inside a template.
function viewOf(packageName: string, viewComponent: Component | undefined): Component {
  if (!viewComponent) throw new Error(`${packageName} ships no viewComponent, so the Canvas cannot render its results`);
  return viewComponent;
}

// The frame height for cards whose View relies on an internal h-full (100%) layout rather
// than flowing at natural content height. Resolves against the panel's MEASURED height:
// useCanvasCardHeight publishes it on the Canvas scroll container, and custom properties
// inherit through the plugin Shadow DOM, so the View's own h-full chain lands on the same
// number. The 80vh fallback is what these cards used before the measurement existed — it
// applies only if a card is rendered outside that container.
const CANVAS_CARD_HEIGHT = `var(${CANVAS_CARD_HEIGHT_VAR}, 80vh)`;

export interface Registration {
  toolName: string;
  viewComponent: Component;
  css?: string;
  /**
   * What makes two results of this tool the SAME THING, so the Canvas shows only the newest —
   * see src/utils/canvasCollapse.ts. Return null for a result that must stand alone (inline
   * content with no backing file, an unrecognised shape); a tool that omits this never collapses,
   * which is what every tool did before this existed.
   *
   * The value is namespaced by toolName at the call site, so two plugins may return the same
   * string without colliding.
   *
   * `storyRoots` is passed to every accessor and used by the file-backed ones: a card's wire path
   * only names a file once it is read against the directories this server registered (#1976, see
   * utils/canvasCardPath.ts). An accessor that does not need it simply declares one parameter.
   */
  identityOf?: (result: unknown, storyRoots: StoryRootDirs) => string | null;
  // Optional fixed frame height for views that rely on an internal h-full layout
  // (vs flowing at natural content height). See PluginFrame's `height` prop.
  height?: string;
  // The View draws its own surface for `data-appearance` on <html>, so PluginFrame must not
  // force its light one under it. See PluginFrame's `followsAppearance` prop.
  followsAppearance?: boolean;
  // How the card draws for a remote cell (#3506), whose files and plugin routes are on its host: the
  // result to draw, or null to list the card by name. A tool without one is listed by name there.
  onRemote?: RemoteCardRule;
}

// Statically-known packages, keyed by package name; the config gates which load.
// Adding a package is one import + one entry here, until a dynamic (HTTP-bundle)
// loader lands — the packages are npm deps, so Vite bundles them at build time.
const PACKAGES: Record<string, Registration> = {
  "@mulmoclaude/markdown-plugin": {
    toolName: markdownPlugin.toolDefinition.name,
    // The package View uses useRuntime() (dispatch/pubsub/locale/openUrl), so wrap
    // it in MulmoTerminal's runtime provider. scope "markdown" matches the server's
    // file-change forward channel; dispatch targets the presentDocument route.
    viewComponent: wrapWithPluginRuntime("markdown", markdownPlugin.toolDefinition.name, viewOf("@mulmoclaude/markdown-plugin", markdownPlugin.viewComponent)),
    css: markdownCss,
    // Fixed frame height instead of flowing at natural content height, so a long
    // document scrolls inside its card rather than pushing the rest of the Canvas
    // down. DIVERGES from MulmoClaude, where presentDocument is in StackView's
    // STACK_NATURAL_TOOLS allowlist and flows.
    height: CANVAS_CARD_HEIGHT,
    // Re-presenting one document supersedes the card showing its older state; inline markdown has
    // no path and stands alone. See canvasIdentity.ts.
    identityOf: documentIdentity,
    followsAppearance: true,
    // Its dispatch reads the document on the host; a picture it links stays this machine's.
    onRemote: drawnAsIs,
  },
  "@mulmoclaude/form-plugin": {
    toolName: formPlugin.toolDefinition.name,
    viewComponent: viewOf("@mulmoclaude/form-plugin", formPlugin.viewComponent),
    css: formCss,
    followsAppearance: true,
    onRemote: drawnAsIs,
  },
  "@mulmoclaude/html-plugin": {
    toolName: htmlPlugin.toolDefinition.name,
    // The presentHtml View uses useRuntime() (dispatch for loadHtml/saveHtml, pubsub
    // for live-refresh). scope "html" matches the server's file-change channel
    // (plugin:html:file:<path>); dispatch targets /api/plugin/presentHtml, where the
    // server intercepts loadHtml/saveHtml (see server/backends/plugins/html.ts).
    viewComponent: wrapWithPluginRuntime("html", htmlPlugin.toolDefinition.name, withHtmlLinks(viewOf("@mulmoclaude/html-plugin", htmlPlugin.viewComponent))),
    css: htmlCss,
    // The View renders an h-full iframe; give it a definite frame height (like the
    // collection card) so the page renders, with internal scroll.
    height: CANVAS_CARD_HEIGHT,
    // The page on disk, so only re-presenting the SAME page collapses. See canvasIdentity.ts.
    identityOf: filePathIdentity,
    followsAppearance: true,
    onRemote: htmlPageOnHost,
  },
  "@mulmochat-plugin/generate-image": {
    toolName: GenerateImagePlugin.plugin.toolDefinition.name,
    viewComponent: viewOf("@mulmochat-plugin/generate-image", GenerateImagePlugin.plugin.viewComponent),
    css: mulmochatPluginCss,
    // The picture travels in the result, base64 (`imageData`).
    onRemote: drawnAsIs,
  },
  "@mulmoclaude/chart-plugin": {
    toolName: chartPlugin.toolDefinition.name,
    // A chart entry may draw from a spreadsheet range (`source`): the View reads it with
    // useRuntime().dispatch({ kind: "readSource" }), which reaches the package's execute through
    // /api/plugin/presentChart, and redraws on the workbook's file channel. Scope "chart" matches
    // the server's (plugin:chart:file:<path>, see backends/files/fileChange.ts). An inline chart
    // needs none of it. Its style.css is self-contained Tailwind.
    viewComponent: wrapWithPluginRuntime("chart", chartPlugin.toolDefinition.name, viewOf("@mulmoclaude/chart-plugin", chartPlugin.viewComponent)),
    css: chartCss,
    // From 4.4.0 its cards turn dark under a dark theme.
    followsAppearance: true,
    onRemote: inlineChartsOnly,
  },
  "@gui-chat-plugin/shapescript": {
    toolName: shapeScriptPlugin.toolDefinition.name,
    // The View needs the runtime as of shapescript-plugin 1.1.0: a model is now a
    // FILE, and the source editor reads and writes it with
    // useRuntime().dispatch({ kind: "loadShape" | "saveShape" }). `useRuntime`
    // THROWS outside a scope provider, so the previous unwrapped registration
    // would not merely lose the save — it would fail the view on mount.
    //
    // scope "shapescript" matches the server's file-change channel
    // (plugin:shapescript:file:<path>, see backends/files/fileChange.ts); dispatch
    // targets /api/plugin/presentShapeScript, where the server intercepts
    // loadShape/saveShape (see server/backends/plugins/shapescript.ts).
    viewComponent: wrapWithPluginRuntime(
      "shapescript",
      shapeScriptPlugin.toolDefinition.name,
      viewOf("@gui-chat-plugin/shapescript", shapeScriptPlugin.viewComponent),
    ),
    css: shapeScriptCss,
    // The WebGL viewport lays out with an internal h-full chain rather than
    // flowing at content height, so it needs the measured card height — same as
    // the other canvas-filling views.
    height: CANVAS_CARD_HEIGHT,
    // The MODEL on disk, so re-presenting the same `.shape` replaces its card
    // instead of stacking another one beside it. Only meaningful since 1.1.0 —
    // before it there was no `data.filePath`, and every result was genuinely a
    // new thing. A result with no filePath (a host with no file layer) returns
    // null here and keeps standing alone, which is correct: nothing identifies
    // it. See canvasIdentity.ts.
    identityOf: filePathIdentity,
    // From 8.3.0 the viewport and toolbar take the host's colours.
    followsAppearance: true,
    onRemote: drawnAsIs,
  },
  "@gui-chat-plugin/brep": {
    toolName: brepPlugin.toolDefinition.name,
    // presentBrep: a solid model built on the server by the OpenCascade kernel. Everything the
    // View shows travels in the result (the mesh it draws, the report, and the STEP / STL /
    // drawing files behind its download buttons), so it needs no runtime, no dispatch and no
    // file route. The `/vue` entry carries the View alone: it imports nothing that reaches the
    // kernel, and its own `execute` refuses, since the tool runs through /api/plugin/presentBrep.
    viewComponent: viewOf("@gui-chat-plugin/brep", brepPlugin.viewComponent),
    css: brepCss,
    // The View is the model at a height the user drags, over a part that scrolls, inside a
    // `height: 100%` column: without a definite frame it has nothing to divide.
    height: CANVAS_CARD_HEIGHT,
    // From 0.2.0 the model sits on the host's colours.
    followsAppearance: true,
    onRemote: drawnAsIs,
  },
  "@mulmoclaude/mulmoscript-plugin": {
    toolName: mulmoScriptPlugin.toolDefinition.name,
    // The storyboard View uses useRuntime() (dispatch kind router + generation
    // pubsub). scope "mulmoScript" matches the server's generation channel
    // (plugin:mulmoScript:generation); dispatch targets /api/plugin/
    // presentMulmoScript, where server/backends/plugins/mulmoscript.ts routes by kind.
    // The host adapter supplies authenticated-media fetch (movie/PDF bytes).
    viewComponent: wrapWithPluginRuntime(
      MULMOSCRIPT_SCOPE,
      mulmoScriptPlugin.toolDefinition.name,
      withMulmoScriptHostAdapter(viewOf("@mulmoclaude/mulmoscript-plugin", mulmoScriptPlugin.viewComponent)),
    ),
    css: mulmoScriptCss,
    // Full storyboard editor with an internal h-full layout — give it a definite
    // frame height (like the collection/html cards) so that chain resolves.
    height: CANVAS_CARD_HEIGHT,
    // The story on disk (`stories/<name>.json`), so this collapses re-opens of ONE story rather
    // than distinct stories. See canvasIdentity.ts.
    identityOf: filePathIdentity,
    followsAppearance: true,
    onRemote: drawnAsIs,
  },
  "@gui-chat-plugin/jinglescript": {
    toolName: jingleScriptPlugin.toolDefinition.name,
    // A player for a rendered jingle (manageJingleScript's renderScore): the audio arrives as a
    // data URI in selectedResult.data, so the View needs no runtime, no dispatch and no file
    // serving, and flows at its natural height. The tool's other actions return no data and
    // therefore no card.
    viewComponent: viewOf("@gui-chat-plugin/jinglescript", jingleScriptPlugin.viewComponent),
    css: jingleScriptCss,
    onRemote: drawnAsIs,
  },
  "@gui-chat-plugin/spreadsheet": {
    toolName: spreadsheetPlugin.toolDefinition.name,
    // The workbook is a file under artifacts/spreadsheets/, and the View reads it and writes cell
    // edits back with useRuntime().dispatch({ kind: "loadSpreadsheet" | "saveSpreadsheet" }), which
    // reaches the package's own execute through /api/plugin/presentSpreadsheet.
    viewComponent: wrapWithPluginRuntime(
      "spreadsheet",
      spreadsheetPlugin.toolDefinition.name,
      viewOf("@gui-chat-plugin/spreadsheet", spreadsheetPlugin.viewComponent),
    ),
    css: spreadsheetCss,
    // The grid scrolls inside an h-full column with the cell editor pinned below it.
    height: CANVAS_CARD_HEIGHT,
    // It draws its own surface, light or dark after the page's `data-appearance`.
    followsAppearance: true,
    onRemote: drawnAsIs,
  },
  // Keyed by the plugins.json `packages` entry (the cfg.packages loop below looks up
  // PACKAGES[name]). The collection engine + presentCollection tool moved to
  // @mulmoclaude/core/collection, so the server loads it from there and plugins.json
  // names it there — this key MUST match, or the loop skips it and the browser has no
  // renderer for presentCollection. The Vue `plugin` itself still ships in
  // @mulmoclaude/collection-plugin/vue (imported above).
  "@mulmoclaude/core/collection": {
    toolName: collectionPlugin.toolDefinition.name,
    // CollectionCardView wraps the package's chat View so it can register its shadow
    // root as the record modal's teleport target (see the component + collectionUi).
    // The binding (data fetch, asset URLs, nav, confirm) is configured once at
    // startup by importing ./composables/collectionUi in main.ts.
    viewComponent: CollectionCardView,
    css: collectionShadowCss,
    // The collection View uses an internal h-full layout (table/kanban scroll
    // areas, and the custom-view iframe has no intrinsic content height). Give it a
    // fixed frame so that chain resolves. MulmoClaude frames this card too, but at its
    // own DEFAULT_PLUGIN_HEIGHT of min(60vh, 560px) — ours is the panel's measured
    // height, chosen here (#50) so the card fills the pane rather than a fraction of it.
    height: CANVAS_CARD_HEIGHT,
    // The collection, by slug alone — NOT slug+itemId, and the same key reconcileCollectionCard
    // uses. See canvasIdentity.ts for both decisions.
    identityOf: collectionIdentity,
    followsAppearance: true,
    onRemote: drawnAsIs,
  },
};

// Local plugin registrations, keyed by directory name.
const localModules = import.meta.glob<{ REGISTRATION: Registration }>("../plugins/*/index.ts", {
  eager: true,
});

const cfg: { packages?: string[]; local?: string[] } = config;
const registry: Record<string, Registration> = {};

for (const name of cfg.packages ?? []) {
  const entry = PACKAGES[name];
  if (entry) registry[entry.toolName] = entry;
}

const localEnabled = new Set(cfg.local ?? []);
for (const [modulePath, mod] of Object.entries(localModules)) {
  // ".../plugins/<name>/index.ts" -> "<name>"
  const name = modulePath.split("/").slice(-2)[0] ?? "";
  if (!localEnabled.has(name)) continue;
  registry[mod.REGISTRATION.toolName] = mod.REGISTRATION;
}

// Accounting is a HOST TOOL, not a plugins.json package: the package exposes only the
// Vue View + the /api/accounting router (no gui-chat-protocol `.` core to load), and
// the server always registers manageAccounting (see server/host-tools.ts). So its View
// registers unconditionally here rather than through the cfg.packages gate above. The
// View needs no runtime wrap — it reads selectedResult.data directly and reaches the
// host via its own configureAccountingHost DI, or a remote cell's host through
// withAccountingHost (see composables/accountingUi.ts).
registry["manageAccounting"] = {
  toolName: "manageAccounting",
  viewComponent: withAccountingHost(AccountingView),
  css: accountingCss,
  // Full canvas app with an internal h-full layout — give it a fixed frame height
  // (like the collection/html cards) so that chain resolves.
  height: CANVAS_CARD_HEIGHT,
  onRemote: drawnAsIs,
};

// Plugins the user installed, registered once their View has loaded (runtimePluginLoader.ts). Reactive
// because that happens after mount: a card whose result arrived first renders when its View does.
const installedRegistry = shallowReactive(new Map<string, Registration>());

/** Put an installed plugin's View in place of the one loaded before (a reinstall), or add it.
 *  A tool this app ships keeps its own View; false says so. */
export function replaceInstalledPlugin(registration: Registration): boolean {
  if (Object.hasOwn(registry, registration.toolName)) return false;
  installedRegistry.set(registration.toolName, registration);
  return true;
}

export function removeInstalledPlugin(toolName: string): void {
  installedRegistry.delete(toolName);
}

export function getPlugin(toolName: string): Registration | undefined {
  return Object.hasOwn(registry, toolName) ? registry[toolName] : installedRegistry.get(toolName);
}

// The Files pane's OPEN FILE: the buffer, the editor it is shown in, how it is read, where the
// reader was in it, and how it is written back. Lifted out of FilesPane.vue, which had reached the
// repo's file-length limit with features queued behind it (#2158). The pane keeps all of the
// markup — this is the half that fetches, decides and remembers.
//
// The functions below are module-level and take a context rather than closing over one. Not a
// style choice: everything here inside a single `useOpenFile` would be one function several times
// past `max-lines-per-function`, and the shape that follows from the limit is also the shape a
// test can drive — each function takes a state it can be handed.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from "vue";
import { createEditor, langKindForFilename, type CmEditor } from "../components/cmEditor";
import { noteEntered } from "./leavingScreen";
import { askTheMachine, bankText, browseQuery, browseUrl, writeBuffer } from "../components/filesPaneApi";
import { bytesPath, isRemoteHost } from "../components/remoteCell";
import type { DirConfigSaveReport } from "../../common/dirConfigSaveReport";
import type { FilesTabState } from "../components/filesPaneState";
import { previewsPastEditCap, restoresPreview, staysOnSameFile } from "../components/filesPreviewMode";
import { diskVersion, previewSrcFor, rawFileSrc } from "../components/filesPreviewSrc";
import { fileMediaKind, filePreviewKind, type FilePreviewKind } from "../components/filePreviewKind";
import { activeThemeVars } from "./useTheme";
import { previewThemeFromVars } from "../../common/previewTheme";
import { absoluteUnder } from "./canvasOpenFile";
import { watchExternalFileChanges } from "./externalFileChanges";
import { fileChannelPath, pluginFileChannel } from "../../common/fileChannel";
import { liveFileScope } from "../../common/previewFileScope";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { requestFileGrant } from "./grantedTab";
import { grantPathFor } from "./symlinkedMedia";
import { outsideGrantPath, withDiskVersion } from "./outsideGrant";
import { diskRevision } from "./diskRevision";
import { symlinkEscapePath } from "../../common/symlinkEscape";
import { ambiguousEntryOf } from "../../common/ambiguousSpelling";
import { FILES_PAGE_ROUTE } from "../../common/filesPage";
import { i18n } from "../i18n";

/** What a save that came back 409 learned: the version now on disk, which "Overwrite" re-sends. */
export interface FileConflict {
  version: string | null;
}

/** Where a reader is in a file: the cursor, and what is on screen. ONE value because they are one
 *  fact — carrying the caret alone left a reader who never clicks at the top of the file (Codex
 *  found that twice, once per field, which is what a field-by-field rule earns). It is the shape a
 *  snapshot already stores, so neither end converts: a remembered state IS a place. */
export type FilePlace = Pick<FilesTabState, "caret" | "topLine" | "previewScrollTop">;

/** The open file itself — what the functions below decide from and what the pane renders. Declared
 *  once: the context they take and the surface they are returned behind are the same buffer seen
 *  from two sides, and writing the fields twice is how the two drift. */
export interface OpenFileBuffer {
  openPath: Ref<string | null>;
  openName: ComputedRef<string>;
  isMarkdown: ComputedRef<boolean>;
  /** What the Preview shows this file as, or null when it has none (#2269). */
  previewKind: ComputedRef<FilePreviewKind | null>;
  dirty: Ref<boolean>;
  /** Bumped on every edit. The search panel needs a dependency that MOVES — see its own comment. */
  editSeq: Ref<number>;
  saving: Ref<boolean>;
  fileError: Ref<string | null>;
  /** Set when the server refuses to serve a file as text (415). Its own state rather than an
   *  error: nothing went wrong — this file simply is not text, and the pane has something to say
   *  about it rather than a failure to report (#2038). */
  unpreviewable: Ref<string | null>;
  /** A page too large to edit, shown in its Preview alone from this page-route URL, which the server
   *  gave for this very file. `unpreviewable` stays set and the buffer clean, so everything that
   *  guards the empty buffer still does; this only decides what is drawn. */
  previewOnlySrc: Ref<string | null>;
  /** The version the open buffer was loaded from; sent back on save so the server can refuse a
   *  write that would clobber someone else's (null = the file didn't exist). */
  baseVersion: Ref<string | null>;
  /** The one-file URL a file no serving route reaches is drawn from: a picture, PDF, video or sound
   *  behind a symlink out of the project (#3301), or a page or media outside the root (#4033). */
  grantedSrc: Ref<string | null>;
  conflict: Ref<FileConflict | null>;
  showPreview: Ref<boolean>;
  /** Where the reader is in the PREVIEW, as its own document last reported (#2157). Lives beside
   *  the editor's caret because it is the same fact about the same file seen in the other view —
   *  which is what makes it ride the snapshot, the carry across a re-read and the reset on
   *  leaving without any of them learning about previews. */
  previewScrollTop: Ref<number>;
  /** What the last save said about a directory's config file (#2624): whether it parsed, and which
   *  keys did not take effect. Null for any other file, and cleared when another file is read. */
  dirConfigReport: Ref<DirConfigSaveReport | null>;
  editor: ShallowRef<CmEditor | null>;
}

interface OpenFileCtx extends OpenFileBuffer {
  cwd: () => string | null;
  /** Whether an outside page or media may be shown through a grant: the right pane only, where the
   *  path came from a click (#4033). The full screen takes its path from the URL, and keeps its
   *  served-directory rule. */
  grantsOutside: () => boolean;
  /** The remote host the pane's root is on, or null for this machine. */
  host: () => string | null;
  /** Which read is the current one. A box rather than a plain counter because the functions that
   *  bump it are module-level and have nothing to close over. */
  reqId: { n: number };
  /** The last read that finished. A background re-check asks nothing while a newer one is out: its
   *  forced re-read would otherwise cancel the file the user just picked. */
  settled: { n: number };
  /** A check that stood aside for a read in flight. The read may have fetched the file before the
   *  change the check was told of, so it is asked again once that read lands. */
  missedCheck: { pending: boolean };
  /** Every open or close asked for, the file already on screen included. Leaving a file waits on its
   *  save first, and any later ask supersedes that departure, whatever order the saves answer in. */
  askSeq: { n: number };
  /** Every open of a DIFFERENT file, and every close. A read already sent gives way only to these: the
   *  file on screen is asked for again by startup replays and restores, which must not cancel it. */
  navSeq: { n: number };
  /** Writes of the buffer: how many are out, and how many have started. A re-check that saw one
   *  cannot tell our own write from someone else's, so it asks nothing then and keeps no answer. */
  writes: { out: number; started: number };
  /** Saves the reader asked for (Save, Overwrite, anything that saves first): how many have failed,
   *  and the one out, if any (`saving` says whether one is). A read waits on them before replacing the buffer. */
  asked: { failures: number; out: Promise<void> };
}

const qs = (ctx: OpenFileCtx, pathRel: string): string => browseQuery(ctx.cwd(), pathRel);
const urlOf = (ctx: OpenFileCtx, route: "text" | "version", pathRel: string): string => browseUrl(ctx.host(), route, qs(ctx, pathRel));

// Every /api route answers a failure as `res.status(4xx).json({ error })`, so the reason a read
// was refused is in the body — reporting only the status turns a fixable problem into a mystery.
const failureReason = (body: Record<string, unknown>, status: number): string =>
  typeof body.error === "string" && body.error !== "" ? body.error : `HTTP ${status}`;

// Save on the way out instead of asking. The editor sits beside a terminal the user is
// working in, so anything that moves the enlargement — a key, a click on the filmstrip —
// would otherwise raise a dialog mid-flow. Nothing is lost either way: the server banks
// three generations of every file it replaces.
//
// A save that loses the version race, or that the server refuses, can't put a banner up (we are
// already leaving), so the buffer is banked instead and the file left as the other writer left it. Everything needed
// is read BEFORE the first await, so an unmount mid-flight can't take the content with it.
// Returns whether the buffer is safe to leave behind — false when NEITHER the save nor the
// backup landed (the server is down, the disk is full). Callers that can stay must stay: with
// no copy anywhere, walking away is the one outcome that loses what was typed.
async function flush(ctx: OpenFileCtx, forRead = false): Promise<boolean> {
  const editor = ctx.editor.value;
  if (!ctx.dirty.value || !ctx.openPath.value || !editor) return true;
  const pathRel = ctx.openPath.value;
  const text = editor.getDoc();
  const editsAt = ctx.editSeq.value;
  const generation = ctx.reqId.n;
  const host = ctx.host();
  const query = qs(ctx, pathRel);
  const outcome = await tracked(ctx, writeBuffer(host, query, text, ctx.baseVersion.value));
  // Banked to where it was written, even when the pane has moved on or gone meanwhile.
  const kept = outcome.status === "saved" || (await bankText(host, query, text));
  // Another read began, or the pane closed, while the write was out: whatever is on screen is not
  // this buffer, so nothing here is touched. The answer still says whether what was typed is safe,
  // which is what a host closing the pane decides on.
  if (generation !== ctx.reqId.n || ctx.openPath.value !== pathRel) return kept && ctx.editSeq.value === editsAt;
  if (!kept) {
    ctx.fileError.value = outcome.status === "error" ? outcome.message : "could not save or back up this file";
    return false;
  }
  // The disk now holds what was written, whether or not the pane stays: the next write is measured from it.
  if (outcome.status === "saved") ctx.baseVersion.value = outcome.version;
  // Typed while the write was out: what was written is not the buffer, so it stays dirty and the
  // caller stays on it rather than leaving those keystrokes behind.
  if (ctx.editSeq.value !== editsAt) return false;
  // Banked for a read that may still be called off: it stays unsaved until that read lands (every adopt clears it).
  if (forRead && outcome.status !== "saved") return true;
  ctx.dirty.value = false;
  ctx.conflict.value = null;
  return true;
}

async function tracked<T>(ctx: OpenFileCtx, write: Promise<T>): Promise<T> {
  ctx.writes.out += 1;
  ctx.writes.started += 1;
  try {
    return await write;
  } finally {
    ctx.writes.out -= 1;
  }
}

/** Whether the pane may leave the buffer it is on. A forced re-read is not leaving it — the conflict
 *  banner's "Reload" is a deliberate discard, and a changed file is read over a clean buffer. */
async function mayLeaveCurrent(ctx: OpenFileCtx, force: boolean): Promise<boolean> {
  if (force) return true;
  // Opening another file is leaving this one. If it couldn't be saved OR banked, staying is
  // the only way not to lose it. Banked only, it stays unsaved until the next file lands: the read
  // can still fail or be called off, and this buffer is what stays on screen then.
  return await flush(ctx, true);
}

/** What a load is measured against, or null for the file already on screen, which is only an ask: it
 *  supersedes a departure still saving, as any ask does, but no read already sent. A forced re-read is
 *  not the user moving, so it asks nothing. */
function navigationFor(ctx: OpenFileCtx, pathRel: string, force: boolean): { asked: number; nav: number } | null {
  if (force) return { asked: ctx.askSeq.n, nav: ctx.navSeq.n };
  ctx.askSeq.n += 1;
  if (pathRel === ctx.openPath.value) return null;
  return { asked: ctx.askSeq.n, nav: ++ctx.navSeq.n };
}

/** `remembered` is a restore asking for the view mode that path was left in. It is applied HERE
 *  rather than by the caller after the await, so the decision sits inside this request's own
 *  generation guard: a load that lost its race must not hand its mode to the file that won. */
async function loadFile(
  ctx: OpenFileCtx,
  pathRel: string,
  force: boolean,
  remembered: FilesTabState | null,
  wanted: () => boolean = () => true,
): Promise<void> {
  const seq = navigationFor(ctx, pathRel, force);
  if (seq === null) return;
  // Once sent, the read gives way to a different file only; that holds while it is saving, too.
  const stillWanted = (): boolean => seq.nav === ctx.navSeq.n && wanted();
  if (!(await mayLeaveCurrent(ctx, force)) || seq.asked !== ctx.askSeq.n || !stillWanted()) return;
  const id = ++ctx.reqId.n;
  const failuresAt = ctx.asked.failures;
  ctx.fileError.value = null;
  // What survives a re-read of the SAME file, and what a different file leaves behind: the mode
  // belongs to the file it was turned on for, and so does the reader's place in it. Carried across
  // the read rather than restored from a snapshot, because this path has no snapshot — the agent
  // editing the file you are reading is what triggers it (see staysOnSameFile).
  const staying = staysOnSameFile(ctx.openPath.value, pathRel);
  const carried = staying ? placeNow(ctx) : null;
  // A page shown in its Preview alone, because it was too large to edit, that comes back small
  // enough: the reader was looking at the page, so the page stays up rather than its source.
  const wasPreviewOnly = staying && ctx.previewOnlySrc.value !== null;
  const editsAt = ctx.editSeq.value;
  try {
    // A picture, PDF, video or sound is never read as text: the text route refuses anything over
    // the edit cap, and these are often bigger than that — which left them saying "too large to
    // edit" (#2269, #2674).
    // The host is taken once, before the read: a pane re-rooted while it is out answers to another one.
    const host = ctx.host();
    const adopt = showsMedia(pathRel) ? await readMedia(ctx, pathRel, host) : await readText(ctx, pathRel, host);
    // Asked again with no await before `adopt`: a caller that stopped wanting it meanwhile wins.
    if (!(await readyToReplace(ctx, { id, editsAt, staying, failuresAt }, stillWanted))) return;
    leaveBehind(ctx, staying);
    adopt();
    if (wasPreviewOnly) keepPagePreviewed(ctx);
    restorePlace(ctx, pathRel, remembered, carried);
  } catch (e) {
    // A save that failed meanwhile has the error line, about the file still on screen.
    if (stillCurrent(ctx, id, stillWanted) && ctx.asked.failures === failuresAt) ctx.fileError.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (id === ctx.reqId.n) settle(ctx, id);
  }
}

/** What belongs to the file on screen, cleared only once the read that replaces it lands: a read that
 *  fails or is called off leaves that file with its banner, Preview and place. `unpreviewable` is the
 *  adopt's own, so the empty buffer behind a refused file is never exposed to Save. */
function leaveBehind(ctx: OpenFileCtx, staying: boolean): void {
  ctx.conflict.value = null;
  ctx.dirConfigReport.value = null;
  if (staying) return;
  ctx.showPreview.value = false;
  ctx.previewScrollTop.value = 0;
}

function settle(ctx: OpenFileCtx, id: number): void {
  ctx.settled.n = id;
  if (!ctx.missedCheck.pending) return;
  ctx.missedCheck.pending = false;
  void checkForExternalChange(ctx);
}

function keepPagePreviewed(ctx: OpenFileCtx): void {
  const previewable = previewSrcOf(ctx, ctx.cwd(), null, ctx.host(), ctx.grantsOutside()) !== "";
  if (ctx.previewOnlySrc.value === null && ctx.unpreviewable.value === null && previewable) ctx.showPreview.value = true;
}

/** Whether the read `id` may still replace the buffer: it is the current one, and nothing typed while
 *  it was out is lost. Typed into the same file, the read stands aside and the next check raises the
 *  conflict; typed into the file being left, that is saved (or banked) first, as leaving always is. */
async function editsKept(ctx: OpenFileCtx, id: number, editsAt: number, staying: boolean): Promise<boolean> {
  if (id !== ctx.reqId.n) return false;
  if (ctx.editSeq.value === editsAt) return true;
  if (staying || !(await flush(ctx, true))) return false;
  return id === ctx.reqId.n;
}

/** Whether a read may replace the buffer now: no save the reader asked for is out, none has failed since
 *  the read began (its answer is about the file still on screen, so that file stays), and what was typed
 *  is kept. Asked again after every wait, since a save can start while the departure's own write is out. */
async function readyToReplace(
  ctx: OpenFileCtx,
  read: { id: number; editsAt: number; staying: boolean; failuresAt: number },
  wanted: () => boolean,
): Promise<boolean> {
  if (ctx.saving.value) await ctx.asked.out;
  if (ctx.asked.failures !== read.failuresAt) return false;
  if (!(await keptIfWanted(ctx, read, wanted)) || !stillCurrent(ctx, read.id, wanted)) return false;
  if (ctx.asked.failures !== read.failuresAt) return false;
  // A save started while the departure's own write was out: wait for it, then ask everything again.
  return !ctx.saving.value || readyToReplace(ctx, { ...read, editsAt: ctx.editSeq.value }, wanted);
}

/** `editsKept`, asked only of a read its caller still wants. */
async function keptIfWanted(ctx: OpenFileCtx, read: { id: number; editsAt: number; staying: boolean }, wanted: () => boolean): Promise<boolean> {
  return wanted() && (await editsKept(ctx, read.id, read.editsAt, read.staying));
}

/** Whether read `id` is still the current one and still wanted by whoever asked for it. */
const stillCurrent = (ctx: OpenFileCtx, id: number, wanted: () => boolean): boolean => id === ctx.reqId.n && wanted();

/** Read `pathRel` as text; returns how to adopt what came back, so the caller adopts it only if
 *  its read is still the current one. */
async function readText(ctx: OpenFileCtx, pathRel: string, host: string | null): Promise<() => void> {
  const res = await fetchWithTimeout(urlOf(ctx, "text", pathRel));
  const data = await jsonBody(res);
  // 415 and 413 are not failures: the file is not text, or too large to edit, and showing it as
  // text is what destroyed spreadsheets before this existed (#2038). Both offer Open in OS, except a
  // page too large to edit that the page route will serve, which shows in its Preview alone.
  const outside = outsideGrantPath(ctx.grantsOutside(), host, pathRel);
  if (res.ok) {
    const granted = outside === null ? null : await grantedUrl(outside);
    return () => adoptGrantedText(ctx, pathRel, data, outside !== null, granted);
  }
  const outsideView = outside !== null && shownWithoutText(res.status, data) ? await grantedUrl(outside) : null;
  if (outsideView !== null) return outsideViewAdoption(ctx, pathRel, data, outsideView);
  const pageSrc = res.status === 413 && outside === null ? previewOnlySrcOf(host, pathRel, data) : null;
  if (pageSrc !== null) return () => adoptPreviewOnly(ctx, pathRel, data, withDiskVersion(pageSrc, refusedVersion(data)));
  if (res.status === 415 || res.status === 413) return () => adoptUnpreviewable(ctx, pathRel, data);
  if (symlinkEscapePath(data) !== null) throw new Error(symlinkProblem("symlinkNotShown", pathRel));
  refuseIfAmbiguous(data, pathRel);
  throw new Error(failureReason(data, res.status));
}

/** Where to draw a page too large to edit: the page route's URL the server put on the 413, which it
 *  gives only for the file it refused, on a host that draws pages (a remote cell's do not). */
const previewOnlySrcOf = (host: string | null, pathRel: string, data: Record<string, unknown>): string | null =>
  typeof data.pageUrl === "string" && data.pageUrl.startsWith(`${FILES_PAGE_ROUTE}/`) && previewsPastEditCap(previewKindOn(host, pathRel))
    ? data.pageUrl
    : null;

/** An outside page or SVG shown in its Preview alone from its grant. The version a 415 carries (the
 *  bytes it refused) rides on the URL, so a rewrite draws again. */
function outsideViewAdoption(ctx: OpenFileCtx, pathRel: string, data: Record<string, unknown>, url: string): () => void {
  return () => adoptPreviewOnly(ctx, pathRel, data, withDiskVersion(url, refusedVersion(data)));
}

/** The version of the bytes a 415 refused, or the revision a 413 gives a file too large to hash; a
 *  symlink refusal reads none. */
const refusedVersion = (data: Record<string, unknown>): string | null => {
  const version = data.version ?? data.revision;
  return typeof version === "string" ? version : null;
};

/** The one-file URL for `path`, or null when the server refused it. */
async function grantedUrl(path: string): Promise<string | null> {
  const grant = await requestFileGrant(path);
  return grant.ok ? grant.url : null;
}

/** An outside page or SVG the text route will not hand over — too large to edit, not UTF-8, or behind
 *  a symlink out of its own folder — which the tab this click used to open showed anyway (#4033). */
const shownWithoutText = (status: number, data: Record<string, unknown>): boolean => status === 413 || status === 415 || symlinkEscapePath(data) !== null;

/** The server refused `pathRel` because its `~` or drive spelling could also mean an entry at the root (#4078). */
function refuseIfAmbiguous(data: unknown, pathRel: string): void {
  const name = ambiguousEntryOf(data);
  if (name !== null) throw new Error(i18n.global.t("outsideFile.ambiguous", { path: pathRel, name }));
}

const symlinkProblem = (key: "symlinkNotShown" | "missing" | "notShown", pathRel: string): string => i18n.global.t(`outsideFile.${key}`, { path: pathRel });

/** A picture, PDF, video or sound: only its version is read, so the external-change check has
 *  something to compare and does not rebuild it on every tick. Over the edit cap the version route
 *  answers 413 with a revision from the file's stat instead, which serves the same purpose. */
async function readMedia(ctx: OpenFileCtx, pathRel: string, host: string | null): Promise<() => void> {
  const res = await fetchWithTimeout(urlOf(ctx, "version", pathRel));
  const data = await jsonBody(res);
  const grantPath = grantPathFor(res.status, data, pathRel);
  // A one-file grant is this server's; a remote file behind a symlink out of its project is not shown.
  if (grantPath !== null && isRemoteHost(host)) throw new Error(symlinkProblem("symlinkNotShown", pathRel));
  if (grantPath !== null) return await readGranted(ctx, pathRel, grantPath, null, "symlinkNotShown");
  refuseIfAmbiguous(data, pathRel);
  if (!res.ok && res.status !== 413) throw new Error(failureReason(data, res.status));
  const version = diskRevision(res, data) ?? null;
  if (res.ok && version === null) throw new Error(`not found: ${pathRel}`);
  const outside = outsideGrantPath(ctx.grantsOutside(), host, pathRel);
  if (outside !== null) return await readGranted(ctx, pathRel, outside, version, "notShown");
  return () => adoptMedia(ctx, pathRel, version);
}

/** Media no serving route reaches, shown through a one-file URL. Behind a symlink out of the project
 *  it has no version — the version route refuses it as the raw route does, so the external-change
 *  check stands aside; outside the root the version route reads it as it reads outside text. */
async function readGranted(
  ctx: OpenFileCtx,
  pathRel: string,
  absPath: string,
  version: string | null,
  refusedKey: "symlinkNotShown" | "notShown",
): Promise<() => void> {
  const grant = await requestFileGrant(absPath);
  if (!grant.ok) throw new Error(symlinkProblem(grant.reason === "missing" ? "missing" : refusedKey, pathRel));
  return () => {
    adoptMedia(ctx, pathRel, version);
    ctx.grantedSrc.value = grant.url;
  };
}

function placeNow(ctx: OpenFileCtx): FilePlace {
  const [caret, topLine] = [ctx.editor.value?.caretAt(), ctx.editor.value?.topLine()];
  const previewScrollTop = ctx.previewScrollTop.value;
  // Absent rather than undefined: `exactOptionalPropertyTypes` treats the two as different, and
  // absent is what "the editor had nothing to say" means here. The top of the preview is absent
  // for the same reason it is for the editor — it is where an unread document already is.
  return { ...(caret ? { caret } : {}), ...(topLine ? { topLine } : {}), ...(previewScrollTop > 0 ? { previewScrollTop } : {}) };
}

/** The screen goes back LAST: `goTo` scrolls the caret into view, and what was visible is the
 *  authoritative answer to "where was I". */
function goToPlace(ctx: OpenFileCtx, place: FilePlace): void {
  if (place.caret) ctx.editor.value?.goTo(place.caret);
  if (place.topLine) ctx.editor.value?.scrollLineToTop(place.topLine);
  // Set unconditionally, so a place that remembers no preview offset puts an unread document at
  // its top rather than leaving the last file's offset to be handed to it. Nothing is scrolled
  // here: the frame asks for this when its document is ready (see useMdPreviewScroll).
  ctx.previewScrollTop.value = place.previewScrollTop ?? 0;
}

/** Put the reader back, from whichever of the two sources this read has. They are exclusive: a
 *  restore knows where they were LAST TIME, a same-file re-read where they are NOW. */
function restorePlace(ctx: OpenFileCtx, pathRel: string, remembered: FilesTabState | null, carried: FilePlace | null): void {
  if (remembered) return applyRemembered(ctx, remembered);
  if (carried && ctx.openPath.value === pathRel && !ctx.unpreviewable.value) goToPlace(ctx, carried);
}

/** Put back what was remembered about the file that just landed. Both halves ask about what
 *  ACTUALLY arrived rather than what was asked for: the path may hold something else now, or
 *  nothing this pane can show. */
function applyRemembered(ctx: OpenFileCtx, remembered: FilesTabState): void {
  ctx.showPreview.value = restoresPreview(remembered, {
    openPath: ctx.openPath.value,
    // Whether there is a Preview to LOAD, not only a kind: an HTML page with no root has no URL,
    // and coming back in a Preview that shows nothing leaves no button to leave it by.
    previewable: previewSrcOf(ctx, ctx.cwd(), null, ctx.host(), ctx.grantsOutside()) !== "",
    unpreviewable: ctx.unpreviewable.value !== null,
  });
  if (remembered.path !== ctx.openPath.value || ctx.unpreviewable.value) return;
  goToPlace(ctx, remembered);
}

/** Put a file the server served as text into the editor. Paired with `adoptUnpreviewable` so the
 *  two outcomes of one request read side by side rather than as branches inside the fetch. */
function adoptText(ctx: OpenFileCtx, pathRel: string, data: Record<string, unknown>): void {
  ctx.openPath.value = pathRel;
  ctx.baseVersion.value = typeof data.version === "string" ? data.version : null;
  ctx.unpreviewable.value = null;
  ctx.previewOnlySrc.value = null;
  ctx.grantedSrc.value = null;
  ctx.editor.value?.setDoc(typeof data.text === "string" ? data.text : "", pathRel.split("/").pop() ?? pathRel);
  ctx.dirty.value = false;
}

/** Text whose Preview is drawn from a one-file URL (an outside page or SVG). Refused, it has no
 *  Preview, so a reader left in one goes back to the editor rather than to an empty frame. */
function adoptGrantedText(ctx: OpenFileCtx, pathRel: string, data: Record<string, unknown>, outside: boolean, granted: string | null): void {
  adoptText(ctx, pathRel, data);
  ctx.grantedSrc.value = granted;
  if (outside && granted === null) ctx.showPreview.value = false;
}

/** Show the "not text" panel for a file the server refused to serve as text. The path is still
 *  adopted so the header names the file the user picked; the buffer is emptied and marked clean so
 *  nothing can be saved over it — an empty editor above real content is what destroyed it (#2038). */
function adoptUnpreviewable(ctx: OpenFileCtx, pathRel: string, data: Record<string, unknown>): void {
  ctx.openPath.value = pathRel;
  // Known for a 415, so the external-change check re-reads it only when it changes rather than every tick.
  ctx.baseVersion.value = refusedVersion(data);
  ctx.grantedSrc.value = null;
  ctx.dirty.value = false;
  ctx.editor.value?.setDoc("", pathRel.split("/").pop() ?? pathRel);
  ctx.unpreviewable.value = typeof data.error === "string" ? data.error : "this file cannot be shown as text";
  ctx.previewOnlySrc.value = null;
  // A file the server will not serve as text has no preview to be in. Reachable now that the mode
  // survives a re-read of the same path: the open `.md` can come back 415 on an external change.
  ctx.showPreview.value = false;
}

function adoptPreviewOnly(ctx: OpenFileCtx, pathRel: string, data: Record<string, unknown>, src: string): void {
  adoptUnpreviewable(ctx, pathRel, data);
  ctx.previewOnlySrc.value = src;
}

/** Show a picture, PDF, video or sound. It is "not text" as far as editing goes — nothing can be
 *  saved over it — but it keeps its version, which the URL carries so a redrawn chart is fetched again. */
function adoptMedia(ctx: OpenFileCtx, pathRel: string, version: string | null): void {
  adoptUnpreviewable(ctx, pathRel, { error: "this file is shown as media" });
  ctx.baseVersion.value = version;
}

async function save(ctx: OpenFileCtx): Promise<void> {
  // Ctrl/Cmd+S reaches here even though the Save button is disabled, and the buffer shown for an
  // unpreviewable file is EMPTY — saving it truncates the file (CodeRabbit on #2038). The server
  // refuses this too; this is so the user sees why rather than an error from a keystroke.
  if (ctx.unpreviewable.value) return;
  if (!ctx.openPath.value || !ctx.editor.value || ctx.saving.value) return;
  ctx.saving.value = true;
  ctx.asked.out = askedWrite(ctx, ctx.openPath.value, ctx.editor.value.getDoc());
  await ctx.asked.out;
}

async function askedWrite(ctx: OpenFileCtx, saved: string, text: string): Promise<void> {
  if (!(await writeOnScreen(ctx, saved, text))) ctx.asked.failures += 1;
}

/** `save`'s write of the buffer on screen, and whether the disk now holds it. */
async function writeOnScreen(ctx: OpenFileCtx, saved: string, text: string): Promise<boolean> {
  ctx.fileError.value = null;
  const editsAt = ctx.editSeq.value;
  const outcome = await tracked(ctx, writeBuffer(ctx.host(), qs(ctx, saved), text, ctx.baseVersion.value));
  ctx.saving.value = false;
  // Closed or torn down while the write was out: what it learned is about a file no longer on screen.
  // No read replaces the buffer while this is out (`readyToReplace` waits), so the path says it all —
  // a read merely STARTED meanwhile has not, and dropping the answer for it would leave it nowhere.
  if (saved !== ctx.openPath.value) return outcome.status === "saved";
  // 409: the file moved on under us (the agent working in this very directory is the likeliest
  // author). Nothing was written — offer the choice instead of picking a loser.
  if (outcome.status === "conflict") {
    ctx.conflict.value = { version: outcome.version };
    return false;
  }
  if (outcome.status === "error") {
    ctx.fileError.value = outcome.message;
    return false;
  }
  ctx.baseVersion.value = outcome.version;
  // What was typed while the write was out is not on disk yet.
  ctx.dirty.value = ctx.editSeq.value !== editsAt;
  ctx.conflict.value = null;
  ctx.dirConfigReport.value = outcome.dirConfig;
  return true;
}

/** Edit ↔ Preview. Preview renders the file ON DISK, so unsaved edits are saved first — the same
 *  promise the pane keeps whenever it is left (#2262). A save that did not land (a conflict, an
 *  error) keeps the editor up: its banner or message is where the reader has to be, and a preview
 *  would show text they did not write. */
async function togglePreview(ctx: OpenFileCtx): Promise<void> {
  if (ctx.showPreview.value) {
    ctx.showPreview.value = false;
    return;
  }
  if (await savedInPlace(ctx)) ctx.showPreview.value = true;
}

/** Save unsaved edits WITHOUT leaving the file, for something that is about to read it from disk —
 *  the Preview, or a line reference handed to the agent. True only when the disk now holds the
 *  buffer and the same file is still open. Unlike `flush` (which is for leaving), a lost race is not
 *  success here: `save` raises the conflict banner and the buffer stays unsaved, so this says no. */
async function savedInPlace(ctx: OpenFileCtx): Promise<boolean> {
  const generation = ctx.reqId.n;
  const saved = ctx.openPath.value;
  if (ctx.dirty.value) await save(ctx);
  // The save is a round trip; the reader may have opened another file meanwhile.
  return !ctx.dirty.value && ctx.reqId.n === generation && ctx.openPath.value === saved;
}

/** Conflict banner — take the disk's copy. The buffer is banked first, so "discard" costs
 *  nothing that can't be fetched back out of the backup store. */
async function discardAndReload(ctx: OpenFileCtx): Promise<void> {
  const pathRel = ctx.openPath.value;
  if (!pathRel || !ctx.editor.value) return;
  // The banner stays up while other reads are out, so Reload acts only while the banner it was pressed
  // on is still the one shown over the same buffer: through the backup, and through its own read.
  const pressedOn = { id: ctx.reqId.n, nav: ctx.navSeq.n, editsAt: ctx.editSeq.value, conflict: ctx.conflict.value };
  const sameBanner = (): boolean => ctx.openPath.value === pathRel && ctx.conflict.value === pressedOn.conflict;
  const stillPressedOn = (): boolean =>
    sameBanner() && ctx.reqId.n === pressedOn.id && ctx.navSeq.n === pressedOn.nav && ctx.editSeq.value === pressedOn.editsAt;
  // "Kept as a backup either way" is the promise the banner makes. If the store refuses it,
  // the honest answer is to keep the buffer rather than discard it anyway.
  const banked = await bankText(ctx.host(), qs(ctx, pathRel), ctx.editor.value.getDoc());
  if (!stillPressedOn()) return;
  if (!banked) {
    ctx.fileError.value = "could not back up your version — nothing was discarded";
    return;
  }
  void loadFile(ctx, pathRel, true, null, sameBanner);
}

/** Conflict banner — keep the buffer, adopting the disk's version as the new baseline so the
 *  retry is a deliberate overwrite rather than another conflict. */
function overwrite(ctx: OpenFileCtx): void {
  if (!ctx.conflict.value || ctx.saving.value) return;
  ctx.baseVersion.value = ctx.conflict.value.version;
  ctx.conflict.value = null;
  void save(ctx);
}

/** Report what `askTheMachine` could not do, in the pane's own alert line (`role="alert"`) — the
 *  message names what failed, so it does not read as the open file's problem. */
async function reportFailure(ctx: OpenFileCtx, attempt: Promise<string | null>): Promise<void> {
  const message = await attempt;
  if (message !== null) ctx.fileError.value = message;
}

/** Hand the open file to the OS's default application (#2038) — the way out of a file the pane
 *  cannot show. */
async function openInOs(ctx: OpenFileCtx): Promise<void> {
  const pathRel = ctx.openPath.value;
  const cwd = ctx.cwd();
  if (!pathRel || !cwd) return;
  await reportFailure(ctx, askTheMachine("/api/files/open", absoluteUnder(cwd, pathRel), `could not open ${pathRel}`));
}

// The file may move under the editor at any moment — the agent working in this directory is
// editing the same files. Three ways of finding out (externalFileChanges.ts): Claude's write hook,
// the server's watch on the open file's channel, and the poll, which is merely late. The 409 on save is still the hard guarantee; these only get the news out before the user
// has typed into a file that already moved.
/** Re-read the version and react: a clean buffer just takes the new content (the pane reads as
 *  a live view), a dirty one raises the banner rather than choosing for the user — unless the file
 *  is now past the edit cap, which the save's 409 reports instead. */
async function checkForExternalChange(ctx: OpenFileCtx): Promise<void> {
  if (!ctx.openPath.value || ctx.saving.value) return;
  const pathRel = ctx.openPath.value;
  const asked = ctx.reqId.n;
  const writesAt = ctx.writes.started;
  if (ctx.writes.out > 0) return;
  // Before the conflict guard: the banner stays up while a read is out, and that read may land a clean file.
  if (ctx.settled.n !== asked) {
    ctx.missedCheck.pending = true;
    return;
  }
  if (ctx.conflict.value) return;
  try {
    const res = await fetchWithTimeout(urlOf(ctx, "version", pathRel));
    const data = await jsonBody(res);
    const onDisk = diskRevision(res, data);
    if (onDisk === undefined) return;
    // Checked after the body: it can arrive well after the headers, and a read started meanwhile wins.
    if (ctx.reqId.n !== asked || ctx.writes.started !== writesAt) return;
    // Still the version we loaded, or the answer arrived after the user moved on.
    if (onDisk === ctx.baseVersion.value || pathRel !== ctx.openPath.value) return;
    if (!ctx.dirty.value) void loadFile(ctx, pathRel, true, null);
    // Only a hash can stand in for the version a save compares against. A 413's stat revision would
    // make "overwrite anyway" fail once for nothing, so that case is left to the save's own 409.
    else if (res.ok) ctx.conflict.value = { version: onDisk };
  } catch {
    // Offline or the server restarted: the next tick asks again, and the save still can't clobber.
  }
}

/** The channel the open document's own changes are announced on, or null when the pane is on
 *  something the server does not watch. Absolute and POSIX-spelled, because that is what the
 *  server resolves and what it will spell the channel back as (common/fileChannel.ts). */
function docChannel(ctx: OpenFileCtx): string | null {
  const pathRel = ctx.openPath.value;
  // This server watches its own disk only, so a remote file has no channel here.
  if (!pathRel || isRemoteHost(ctx.host())) return null;
  const absPath = fileChannelPath(absoluteUnder(ctx.cwd(), pathRel));
  const scope = liveFileScope(absPath);
  return scope === null ? null : pluginFileChannel(scope, absPath);
}

// Closing the tab or reloading is also leaving the file. `keepalive` lets the request outlive
// the page — capped at 64 KB by the browser, so a very large buffer may not make it out, which
// is the one hole autosave can't close.
function onPageHide(ctx: OpenFileCtx): void {
  const editor = ctx.editor.value;
  if (!ctx.dirty.value || !ctx.openPath.value || !editor) return;
  const pathRel = ctx.openPath.value;
  const text = editor.getDoc();
  // Both, unconditionally: there is no awaiting an answer here, so the only way to honour
  // "your version is kept either way" is to bank it whether or not the write wins the race.
  // The cost is one redundant generation per tab-close with unsaved edits.
  void bankText(ctx.host(), qs(ctx, pathRel), text, true);
  void writeBuffer(ctx.host(), qs(ctx, pathRel), text, ctx.baseVersion.value, true);
}

/** Leave the open file with nothing in its place — the last tab closing. Saved on the way out like
 *  any other departure, and kept when it could be neither saved nor backed up, for `flush`'s reason.
 *  The generation moves first so a read still in flight cannot land in the emptied pane. */
async function closeFile(ctx: OpenFileCtx): Promise<boolean> {
  const asked = ++ctx.askSeq.n;
  ctx.navSeq.n += 1;
  // Banked only, it stays unsaved until the close commits below: any later ask can still overtake it.
  if (!(await flush(ctx, true)) || asked !== ctx.askSeq.n) return false;
  ctx.reqId.n += 1;
  ctx.openPath.value = null;
  ctx.grantedSrc.value = null;
  ctx.baseVersion.value = null;
  ctx.conflict.value = null;
  ctx.unpreviewable.value = null;
  ctx.previewOnlySrc.value = null;
  ctx.fileError.value = null;
  ctx.showPreview.value = false;
  ctx.previewScrollTop.value = 0;
  ctx.editor.value?.setDoc("", "");
  ctx.dirty.value = false;
  return true;
}

/** Everything the pane's re-root has to undo here. The generation is bumped FIRST, for the reason
 *  the pane's own teardown gives: a read already in flight would otherwise land after the re-root
 *  and adopt the OLD project's content, because its `id === reqId` check still passes. */
function teardown(ctx: OpenFileCtx): void {
  ctx.reqId.n += 1;
  ctx.askSeq.n += 1;
  ctx.navSeq.n += 1;
  ctx.editor.value?.destroy();
  ctx.editor.value = null;
  ctx.openPath.value = null;
  ctx.dirty.value = false;
  ctx.baseVersion.value = null;
  ctx.conflict.value = null;
  ctx.showPreview.value = false;
  ctx.previewScrollTop.value = 0;
  ctx.previewOnlySrc.value = null;
}

export interface OpenFile extends OpenFileBuffer {
  /** The `src` of the Markdown preview iframe. The version is what makes this URL change when the
   *  file does — without it the browser keeps serving the rendering it already has, and a full
   *  page reload was the only way to see an edit another cell's agent had made (#2136). */
  previewSrc: ComputedRef<string>;
  /** The token the Markdown Preview's document was given, and the only one its messages may carry. */
  previewToken: ComputedRef<string | null>;
  /** Which read is current, for a caller whose own decision depends on not having been overtaken. */
  generation: () => number;
  attach: (host: HTMLElement) => void;
  teardown: () => void;
  /** `wanted` is asked before the read lands or reports a failure: false calls the read off, and the
   *  file on screen stays as a failed read would leave it. */
  load: (pathRel: string, force?: boolean, remembered?: FilesTabState | null, wanted?: () => boolean) => Promise<void>;
  flush: () => Promise<boolean>;
  /** Save and put nothing in the file's place. False when it could not be left. */
  close: () => Promise<boolean>;
  save: () => Promise<void>;
  /** Switch between Edit and Preview, saving unsaved edits before Preview. */
  togglePreview: () => Promise<void>;
  /** Save here and report whether the disk now holds the buffer (see `savedInPlace`). */
  savedInPlace: () => Promise<boolean>;
  discardAndReload: () => Promise<void>;
  overwrite: () => void;
  openInOs: () => Promise<void>;
  /** Say why something the pane asked the machine for did not happen — a reveal, a Canvas open. */
  reportFailure: (attempt: Promise<string | null>) => Promise<void>;
  /** Where the reader is right now, for a snapshot. */
  place: () => FilePlace;
}

// The app's theme as the preview's colours (#2263) — null when there is none to pass on, and the
// document then follows the reader's system theme as it always did.
const previewTheme = computed(() => (activeThemeVars.value ? previewThemeFromVars(activeThemeVars.value) : null));

/** The Preview frame's `src` for the open file, or "" when it has no Preview. */
function previewSrcOf(buffer: OpenFileBuffer, cwd: string | null, token: string | null, host: string | null, grants: boolean): string {
  const kind = buffer.previewKind.value;
  const pathRel = buffer.openPath.value;
  if (buffer.previewOnlySrc.value !== null) return buffer.previewOnlySrc.value;
  if (!pathRel || !kind) return "";
  const version = diskVersion(buffer.baseVersion.value, buffer.conflict.value);
  if (buffer.grantedSrc.value !== null) return withDiskVersion(buffer.grantedSrc.value, version);
  // An outside page or SVG with no grant: no route serves it, so it has no Preview to draw.
  if (outsideGrantPath(grants, host, pathRel) !== null) return "";
  // A remote file's through the byte proxy (#3506); its kinds exclude the page, served by path.
  return bytesPath(host, previewSrcFor(kind, cwd, pathRel, version, previewTheme.value, token));
}

/** The Markdown Preview's document with a token of its own (#2515): a fresh one whenever the
 *  document does, which is exactly when the src would change anyway. */
function previewOf(buffer: OpenFileBuffer, cwd: string | null, host: string | null, grants: boolean): { src: string; token: string | null } {
  const token = buffer.previewKind.value === "markdown" ? crypto.randomUUID() : null;
  return { src: previewSrcOf(buffer, cwd, token, host, grants), token };
}

// Pictures, PDFs and media are served as bytes, a remote file's through the byte proxy (#3506).
const showsMedia = (pathRel: string): boolean => fileMediaKind(pathRel) !== null;

// A remote file's Preview comes through the byte proxy, which carries rendered documents and raw
// files; an HTML page is served beside the files it links to, so it has none there.
const previewKindOn = (host: string | null, name: string): FilePreviewKind | null => {
  const kind = filePreviewKind(name);
  return kind === "html" && isRemoteHost(host) ? null : kind;
};

/** The refs one open file is made of, empty. */
function newBuffer(host: () => string | null): OpenFileBuffer {
  const openPath = ref<string | null>(null);
  const openName = computed(() => (openPath.value ? (openPath.value.split("/").pop() ?? "") : ""));
  return {
    openPath,
    openName,
    isMarkdown: computed(() => langKindForFilename(openName.value) === "markdown"),
    previewKind: computed(() => (openPath.value ? previewKindOn(host(), openPath.value) : null)),
    dirty: ref(false),
    editSeq: ref(0),
    saving: ref(false),
    fileError: ref<string | null>(null),
    unpreviewable: ref<string | null>(null),
    previewOnlySrc: ref(null),
    baseVersion: ref<string | null>(null),
    grantedSrc: ref<string | null>(null),
    conflict: ref<FileConflict | null>(null),
    showPreview: ref(false),
    previewScrollTop: ref(0),
    dirConfigReport: ref<DirConfigSaveReport | null>(null),
    editor: shallowRef<CmEditor | null>(null),
  };
}

export function useOpenFile(cwd: () => string | null, host: () => string | null = () => null, grantsOutside: () => boolean = () => false): OpenFile {
  const buffer = newBuffer(host);
  const ctx: OpenFileCtx = {
    ...buffer,
    cwd,
    host,
    grantsOutside,
    reqId: { n: 0 },
    settled: { n: 0 },
    missedCheck: { pending: false },
    askSeq: { n: 0 },
    navSeq: { n: 0 },
    writes: { out: 0, started: 0 },
    asked: { failures: 0, out: Promise.resolve() },
  };
  const preview = computed(() => previewOf(buffer, cwd(), host(), grantsOutside()));

  const pageHide = (): void => onPageHide(ctx);
  let stopWatchingExternal: (() => void) | null = null;
  onMounted(() => {
    window.addEventListener("pagehide", pageHide);
    stopWatchingExternal = watchExternalFileChanges({
      cwd,
      openPath: () => ctx.openPath.value,
      docChannel: () => docChannel(ctx),
      recheck: () => void checkForExternalChange(ctx),
    });
  });
  onBeforeUnmount(() => {
    window.removeEventListener("pagehide", pageHide);
    stopWatchingExternal?.();
  });

  return {
    ...buffer,
    previewSrc: computed(() => preview.value.src),
    previewToken: computed(() => preview.value.token),
    generation: () => ctx.reqId.n,
    attach: (host) =>
      (buffer.editor.value = createEditor(host, () => {
        buffer.dirty.value = true;
        noteEntered(host);
        // `dirty` only ever goes false->true, so it cannot tell the search panel that the text has
        // changed AGAIN. CodeMirror's document is not reactive either, so this counter is the only
        // thing that moves on a second keystroke (see useFileSearchPanel's `buffer`).
        buffer.editSeq.value += 1;
      })),
    teardown: () => teardown(ctx),
    load: (pathRel, force = false, remembered = null, wanted) => loadFile(ctx, pathRel, force, remembered, wanted),
    flush: () => flush(ctx),
    close: () => closeFile(ctx),
    save: () => save(ctx),
    togglePreview: () => togglePreview(ctx),
    savedInPlace: () => savedInPlace(ctx),
    discardAndReload: () => discardAndReload(ctx),
    overwrite: () => overwrite(ctx),
    openInOs: () => openInOs(ctx),
    reportFailure: (attempt) => reportFailure(ctx, attempt),
    place: () => placeNow(ctx),
  };
}

/** A picture, PDF, video or sound: no text to edit, so the "not text" panel shows the file itself (#2269, #2674). */
export function openFileMedia(
  file: Pick<OpenFile, "openPath" | "baseVersion" | "grantedSrc">,
  cwd: () => string | null,
  host: () => string | null = () => null,
) {
  const mediaKind = computed(() => (file.openPath.value && showsMedia(file.openPath.value) ? fileMediaKind(file.openPath.value) : null));
  const mediaSrc = computed(() => {
    if (!file.openPath.value || !mediaKind.value) return "";
    const granted = file.grantedSrc.value;
    return granted !== null ? withDiskVersion(granted, file.baseVersion.value) : rawFileSrc(cwd(), file.openPath.value, file.baseVersion.value, host());
  });
  return { mediaKind, mediaSrc };
}

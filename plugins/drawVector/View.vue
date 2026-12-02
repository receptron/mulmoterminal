<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResult, ToolResultComplete } from "gui-chat-protocol";
import { agentDrawing, handBackText, isDrawingData, shownDrawing } from "./drawingData";
import type { Drawing } from "./drawing";
import { toSvg } from "./svg";
import { addObject, changeObject, replaceObject, type Transform } from "./transformEditing";
import { addPoint, newPath, pullLastPoint, removePoint } from "./pathEditing";
import type { PathObject, Point } from "./objects";
import PointEditor from "./PointEditor.vue";
import PenLayer from "./PenLayer.vue";
import { MAX_EXPORT_WIDTH_PX, pngSize, saveSvg, savePng, svgDataUrl } from "./vectorExport";
import TransformHandles from "./TransformHandles.vue";
import ObjectTree from "./ObjectTree.vue";
import PaintControls from "./PaintControls.vue";
import AlignBar from "./AlignBar.vue";
import { changeAtPath, moveAtPath, objectAtPath, samePath, treeRows, type TreePath } from "./tree";
import { alignObjects, distributeObjects, movableCount, type AlignEdge, type DistributeAxis } from "./align";
import { DRAW_MESSAGES } from "./i18n";
import { canRedo, canUndo, recordEdit, redoEdit, startHistory, undoEdit, type EditHistory } from "../editorKit/editHistory";
import { historyStepOf, isTypingTarget, pressFocusesItself, type HistoryStep } from "../editorKit/historyKeys";

const props = defineProps<{
  selectedResult: ToolResultComplete;
  sendTextMessage: (text: string) => boolean;
}>();
const emit = defineEmits<{ updateResult: [update: Partial<ToolResult>] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

// Squares behind a transparent drawing, so what will be see-through reads as such.
const CHECKERBOARD = { backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };

const data = computed(() => (isDrawingData(props.selectedResult.data) ? props.selectedResult.data : null));
const drawing = ref<Drawing | null>(data.value ? shownDrawing(data.value, props.selectedResult.viewState) : null);
// What is selected, as places in the tree: the list and the paint controls reach inside groups.
const selection = ref<TreePath[]>([]);
/** The one top-level object the handles, point editing and the pen act on, when exactly one is selected. */
const selected = computed(() => {
  const [only, ...others] = selection.value;
  return only && others.length === 0 && only.length === 1 ? (only[0] ?? null) : null;
});
/** Every selected top-level object: what align and distribute move, and what is outlined on the drawing. */
const topLevelSelection = computed(() => selection.value.flatMap((path) => (path.length === 1 && path[0] !== undefined ? [path[0]] : [])));
const sent = ref(false);
const saving = ref(false);
const pngWidth = ref(data.value ? Math.round(drawing.value?.width ?? 0) : 0);

// What the card shows is the SVG the export saves, as an image: the same bytes, and nothing in it can run in the page.
const imageUrl = computed(() => (drawing.value ? svgDataUrl(toSvg(drawing.value)) : ""));
const exportedSize = computed(() => (drawing.value ? pngSize(drawing.value, pngWidth.value) : null));

// The drawings kept so far, for undo and redo: each save is one step, so a drag is one.
const history = shallowRef<EditHistory<Drawing> | null>(drawing.value ? startHistory(drawing.value) : null);
const undoable = computed(() => history.value !== null && canUndo(history.value));
const redoable = computed(() => history.value !== null && canRedo(history.value));

function keep() {
  if (!drawing.value) return;
  emit("updateResult", { viewState: { ...props.selectedResult.viewState, drawing: drawing.value } });
}

function persist() {
  if (drawing.value && history.value) history.value = recordEdit(history.value, drawing.value);
  keep();
}

const card = ref<HTMLElement | null>(null);

/** The card keeps the keys after a step: the button pressed may now be disabled, which drops focus to
 *  the page, and the next Cmd+Z would then reach nothing. */
async function keepFocusOnCard() {
  await nextTick();
  const root = card.value?.getRootNode();
  const active = root instanceof Document || root instanceof ShadowRoot ? root.activeElement : null;
  const lost = !card.value?.contains(active) || (active instanceof HTMLButtonElement && active.disabled);
  if (card.value && lost) card.value.focus({ preventScroll: true });
}

/** Back or forward one kept drawing. What was selected may not exist in it, so nothing is. */
function stepHistory(step: HistoryStep) {
  if (!history.value) return;
  const moved = step === "undo" ? undoEdit(history.value) : redoEdit(history.value);
  if (moved === history.value) return;
  history.value = moved;
  drawing.value = moved.present;
  selection.value = [];
  selectedPoint.value = null;
  mode.value = "select";
  sent.value = false;
  keep();
  void keepFocusOnCard();
}

// A press anywhere on the card brings the keys here and not to another card. The drawing's surfaces
// prevent the press's default (for their drags), which also stops the browser moving focus, so the
// card takes it itself, unless the press landed on something that takes focus of its own.
function focusOnPress(event: PointerEvent) {
  if (card.value && !pressFocusesItself(event.target)) card.value.focus({ preventScroll: true });
}

function onKey(event: KeyboardEvent) {
  const { key, metaKey, ctrlKey, shiftKey, altKey } = event;
  const step = historyStepOf({ key, metaKey, ctrlKey, shiftKey, altKey, inField: isTypingTarget(event.target) });
  if (step === null) return;
  event.preventDefault();
  stepHistory(step);
}

/** A drag on its way: redrawn, kept on commit. */
function setTransform(transform: Transform) {
  if (!drawing.value || selected.value === null) return;
  drawing.value = changeObject(drawing.value, selected.value, transform);
  sent.value = false;
}

function resetToAgent() {
  if (!data.value) return;
  selection.value = [];
  drawing.value = agentDrawing(data.value);
  sent.value = false;
  persist();
}

function sendToAgent() {
  if (drawing.value) sent.value = props.sendTextMessage(handBackText(drawing.value));
}

async function save(format: "svg" | "png") {
  if (!drawing.value) return;
  saving.value = true;
  try {
    if (format === "svg") saveSvg(drawing.value);
    else await savePng(drawing.value, pngWidth.value);
  } catch (error) {
    console.error("[drawVector] could not export", error);
  } finally {
    saving.value = false;
  }
}

function setPngWidth(event: Event) {
  if (event.target instanceof HTMLInputElement && event.target.value.trim() !== "") pngWidth.value = Number(event.target.value);
}

const selectedObject = computed(() => (selected.value === null ? undefined : drawing.value?.objects[selected.value]));

// What a press on the drawing does: pick and transform objects, edit the selected path's points, or draw with the pen.
type Mode = "select" | "points" | "pen";
const MODES: readonly Mode[] = ["select", "points", "pen"];
const MODE_ICONS: Record<Mode, string> = { select: "arrow_selector_tool", points: "polyline", pen: "stylus" };
const mode = ref<Mode>("select");
const selectedPoint = ref<number | null>(null);
// A closed shape needs three points to stay closed.
const MIN_CLOSED_POINTS = 3;

/** The selected object when it is a path the user may change. */
const editablePath = computed<PathObject | null>(() => (selectedObject.value?.kind === "path" && !selectedObject.value.locked ? selectedObject.value : null));
/** The path the pen adds to: the selected open path, or none yet (the pen's first press makes one). */
const penPath = computed(() => (editablePath.value && !editablePath.value.closed ? editablePath.value : null));

function choose(index: number | null) {
  selection.value = index === null ? [] : [[index]];
  selectedPoint.value = null;
}

/** A path in the tree chosen; with Shift it is added to the selection, or taken out of it. */
function pick(path: TreePath | null, additive: boolean) {
  selectedPoint.value = null;
  if (path === null) selection.value = additive ? selection.value : [];
  else if (!additive) selection.value = [path];
  else if (selection.value.some((chosen) => samePath(chosen, path))) selection.value = selection.value.filter((chosen) => !samePath(chosen, path));
  else selection.value = [...selection.value, path];
}

const pickOnDrawing = (index: number | null, additive: boolean) => pick(index === null ? null : [index], additive);

/** A change made in one step (a toggle, a move, an alignment): redrawn and kept. */
function apply(next: Drawing) {
  drawing.value = next;
  sent.value = false;
  persist();
}

function toggleAt(path: TreePath, field: "visible" | "locked") {
  const object = drawing.value ? objectAtPath(drawing.value.objects, path) : undefined;
  if (drawing.value && object) apply(changeAtPath(drawing.value, path, field === "visible" ? { visible: !object.visible } : { locked: !object.locked }));
}

function moveInTree(path: TreePath, direction: 1 | -1) {
  if (!drawing.value) return;
  const moved = moveAtPath(drawing.value, path, direction);
  selection.value = [moved.path];
  apply(moved.drawing);
}

/** The one selected object, at any depth: what the paint controls edit. */
const paintTarget = computed(() => {
  const [only, ...others] = selection.value;
  return only && others.length === 0 && drawing.value ? objectAtPath(drawing.value.objects, only) : undefined;
});

/** A paint or name change on its way: redrawn, kept on commit. */
function setPaint(changes: Record<string, unknown>) {
  const [only] = selection.value;
  if (!drawing.value || !only) return;
  drawing.value = changeAtPath(drawing.value, only, changes);
  sent.value = false;
}

const alignSelection = (edge: AlignEdge) => drawing.value && apply(alignObjects(drawing.value, topLevelSelection.value, edge));
const distributeSelection = (axis: DistributeAxis) => drawing.value && apply(distributeObjects(drawing.value, topLevelSelection.value, axis));
const rows = computed(() => (drawing.value ? treeRows(drawing.value.objects) : []));

// Edit points is offered only while a path is selected; if the selection leaves it, the handles take over again.
function setMode(next: Mode) {
  mode.value = next;
  selectedPoint.value = null;
}

/** The selected path changed (a drag on its way, or one step): redrawn; `keep` also keeps it. */
function setPath(path: PathObject, keep = false) {
  if (!drawing.value || selected.value === null) return;
  drawing.value = replaceObject(drawing.value, selected.value, path);
  sent.value = false;
  if (keep) persist();
}

function removeSelectedPoint(index = selectedPoint.value) {
  if (!editablePath.value || index === null) return;
  setPath(removePoint(editablePath.value, index), true);
  selectedPoint.value = null;
}

function toggleClosed() {
  if (editablePath.value) setPath({ ...editablePath.value, closed: !editablePath.value.closed }, true);
}

// The document and selection before the pen's current press, so a press the browser cancels can be undone.
const beforePress = ref<{ drawing: Drawing; selection: TreePath[] } | null>(null);

/** The pen's press: a point on the path being drawn, starting a new path when there is none. */
function penAdd(at: Point) {
  if (!drawing.value) return;
  beforePress.value = { drawing: drawing.value, selection: selection.value };
  if (!penPath.value) {
    const added = addObject(drawing.value, newPath("path"));
    if (added.index === null) return;
    drawing.value = added.drawing;
    choose(added.index);
  }
  if (penPath.value) setPath(addPoint(penPath.value, at));
}

function penPull(pointer: Point) {
  if (penPath.value) setPath(pullLastPoint(penPath.value, pointer));
}

function penCancel() {
  if (!beforePress.value) return;
  drawing.value = beforePress.value.drawing;
  selection.value = beforePress.value.selection;
  selectedPoint.value = null;
  beforePress.value = null;
  persist();
}

function penCommit() {
  beforePress.value = null;
  persist();
}

function penClose() {
  if (penPath.value) setPath({ ...penPath.value, closed: true }, true);
  mode.value = "select";
}
</script>

<template>
  <div
    v-if="data && drawing"
    ref="card"
    class="ek-root focus:outline-none"
    tabindex="-1"
    data-testid="draw-card"
    @keydown="onKey"
    @pointerdown.capture="focusOnPress"
  >
    <div class="ek-toolbar">
      <!-- Kept for an untitled drawing too: it is what pushes the tools to the right edge. -->
      <div class="ek-title" data-testid="draw-title" :title="drawing.title || undefined">
        <template v-if="drawing.title">
          <span class="material-symbols-outlined text-[18px] text-[var(--ek-muted)]" aria-hidden="true">draw</span>
          <span>{{ drawing.title }}</span>
        </template>
      </div>
      <div class="flex items-center gap-1" role="group" :aria-label="t('drawVector.modes.title')">
        <button
          v-for="each in MODES"
          :key="each"
          type="button"
          :data-testid="`draw-mode-${each}`"
          class="ek-tool"
          :aria-pressed="mode === each"
          :disabled="each === 'points' && !editablePath"
          :title="t(`drawVector.modes.${each}`)"
          @click="setMode(each)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">{{ MODE_ICONS[each] }}</span><span class="ek-sr">{{ t(`drawVector.modes.${each}`) }}</span>
        </button>
        <template v-if="mode === 'points' && editablePath">
          <button
            type="button"
            data-testid="draw-delete-point"
            class="ek-tool"
            :disabled="selectedPoint === null"
            :title="t('drawVector.points.remove')"
            @click="removeSelectedPoint()"
          >
            <span class="material-symbols-outlined" aria-hidden="true">delete</span><span class="ek-sr">{{ t("drawVector.points.remove") }}</span>
          </button>
          <button
            type="button"
            data-testid="draw-toggle-closed"
            class="ek-tool"
            :disabled="!editablePath.closed && editablePath.points.length < MIN_CLOSED_POINTS"
            :title="editablePath.closed ? t('drawVector.points.open') : t('drawVector.points.close')"
            @click="toggleClosed"
          >
            <span class="material-symbols-outlined" aria-hidden="true">{{ editablePath.closed ? "timeline" : "pentagon" }}</span><span class="ek-sr">{{
              editablePath.closed ? t("drawVector.points.open") : t("drawVector.points.close")
            }}</span>
          </button>
        </template>
        <button v-if="mode === 'pen'" type="button" data-testid="draw-pen-done" class="ek-btn" @click="mode = 'select'">
          <span class="material-symbols-outlined" aria-hidden="true">check</span>{{ t("drawVector.pen.done") }}
        </button>
      </div>
      <span class="ek-divider" aria-hidden="true" />
      <button type="button" data-testid="draw-undo" class="ek-tool" :disabled="!undoable" :title="t('drawVector.undo')" @click="stepHistory('undo')">
        <span class="material-symbols-outlined" aria-hidden="true">undo</span><span class="ek-sr">{{ t("drawVector.undo") }}</span>
      </button>
      <button type="button" data-testid="draw-redo" class="ek-tool" :disabled="!redoable" :title="t('drawVector.redo')" @click="stepHistory('redo')">
        <span class="material-symbols-outlined" aria-hidden="true">redo</span><span class="ek-sr">{{ t("drawVector.redo") }}</span>
      </button>
      <button type="button" data-testid="draw-reset" class="ek-tool" :title="t('drawVector.reset')" @click="resetToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span><span class="ek-sr">{{ t("drawVector.reset") }}</span>
      </button>
      <button type="button" data-testid="draw-send" class="ek-tool" :title="sent ? t('drawVector.sent') : t('drawVector.send')" @click="sendToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">send</span
        ><span class="ek-sr">{{ sent ? t("drawVector.sent") : t("drawVector.send") }}</span>
      </button>
      <button
        type="button"
        data-testid="draw-save-png"
        class="ek-primary"
        :disabled="saving"
        :title="exportedSize ? `${exportedSize.width} x ${exportedSize.height}` : undefined"
        @click="save('png')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ saving ? t("drawVector.saving") : t("drawVector.savePng") }}
      </button>
    </div>
    <p v-if="data.note" class="ek-note border-b border-[var(--ek-border)] px-3 py-2">{{ data.note }}</p>
    <div class="ek-body">
      <div class="ek-stage">
        <div class="relative max-w-full">
          <img
            :src="imageUrl"
            data-testid="draw-preview"
            :alt="t('drawVector.preview', { width: drawing.width, height: drawing.height })"
            class="block max-h-[60vh] max-w-full select-none rounded-[3px] object-contain shadow-[0_8px_30px_rgba(0,0,0,0.45)]"
            :style="CHECKERBOARD"
            draggable="false"
          />
          <PenLayer
            v-if="mode === 'pen'"
            :path="penPath"
            :width="drawing.width"
            :height="drawing.height"
            @add="penAdd"
            @pull="penPull"
            @close="penClose"
            @finish="mode = 'select'"
            @commit="penCommit"
            @cancel="penCancel"
          />
          <!-- Keyed by the object, so choosing another one mid-drag ends that drag rather than carrying it over. -->
          <PointEditor
            v-else-if="mode === 'points' && editablePath"
            :key="selected ?? -1"
            :path="editablePath"
            :selected-point="selectedPoint"
            :width="drawing.width"
            :height="drawing.height"
            @update="setPath"
            @commit="persist"
            @select-point="selectedPoint = $event"
            @remove="removeSelectedPoint"
          />
          <TransformHandles
            v-else
            :objects="drawing.objects"
            :selected="selected"
            :outlined="topLevelSelection"
            :width="drawing.width"
            :height="drawing.height"
            @select="pickOnDrawing"
            @update="setTransform"
            @commit="persist"
          />
        </div>
      </div>
      <div class="ek-panel">
        <div class="ek-tabpanel">
          <p v-if="mode === 'pen'" class="ek-note" data-testid="draw-pen-hint">{{ t("drawVector.pen.hint") }}</p>
          <p class="ek-note" data-testid="draw-hint">
            {{ paintTarget?.locked ? t("drawVector.locked", { name: paintTarget.name }) : (paintTarget?.name ?? t("drawVector.hint")) }}
          </p>
          <ObjectTree :rows="rows" :selection="selection" @select="pick" @toggle="toggleAt" @move="moveInTree" />
          <AlignBar :count="drawing ? movableCount(drawing, topLevelSelection) : 0" @align="alignSelection" @distribute="distributeSelection" />
          <PaintControls v-if="paintTarget" :key="selection[0]?.join('-') ?? ''" :object="paintTarget" @change="setPaint" @commit="persist" />
          <section class="flex flex-col gap-2">
            <h3 class="ek-heading">{{ t("drawVector.export") }}</h3>
            <div class="ek-wrap">
              <button type="button" data-testid="draw-save-svg" class="ek-btn" :disabled="saving" @click="save('svg')">
                <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ t("drawVector.saveSvg") }}
              </button>
              <label for="draw-png-width" class="ek-label">{{ t("drawVector.pngWidth") }}</label>
              <input id="draw-png-width" type="number" min="1" :max="MAX_EXPORT_WIDTH_PX" class="ek-input w-24" :value="pngWidth" @input="setPngWidth" />
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

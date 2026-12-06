<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { EditorViewEmits, EditorViewProps } from "../editorKit/viewProps";
import { oncePerFrame } from "../editorKit/oncePerFrame";
import {
  ADJUSTMENT_GROUPS,
  ADJUSTMENT_SPECS,
  formatAdjustment,
  NEUTRAL_ADJUSTMENTS,
  type AdjustmentGroup,
  type AdjustmentName,
  type Adjustments,
} from "./adjustments";
import { GEOMETRY_SPECS, isMirrored, NEUTRAL_GEOMETRY, orientedSize, sliderOnScreen, turnedOnScreen, type Geometry, type GeometryName } from "./geometry";
import { turnPerspective } from "./perspective";
import {
  aspectRatio,
  CROP_ASPECTS,
  fitAspect,
  FULL_FRAME,
  mirrorCropHorizontally,
  mirrorCropVertically,
  turnCrop,
  type CropAspectName,
  type CropRect,
} from "./crop";
import CropOverlay from "./CropOverlay.vue";
import { tiltShiftBand, tiltShiftGuideStyle } from "./tiltShift";
import { autoRequestText, handBackText, isRetouchData, shownMasks, retouchedFileName, shownAdjustments, shownFilter, shownGeometry } from "./retouchData";
import type { Filter } from "./filters";
import FilterRow from "./FilterRow.vue";
import { photoStats } from "./photoStats";
import { masksInWholeFrame, normalizeMasks, type Mask, type MaskShape } from "./masks";
import MaskPanel from "./MaskPanel.vue";
import MaskHandles from "./MaskHandles.vue";
import BrushCanvas from "./BrushCanvas.vue";
import GroupHeading from "./GroupHeading.vue";
import PathBar from "./PathBar.vue";
import { DEFAULT_BRUSH, type BrushTool } from "./brush.js";
import { loadGrantedImage, paintMaskOverlay, paintPreview, previewPixels, saveFullResolution, thumbnailPixels, type Tone } from "./canvasRender";
import { RETOUCH_MESSAGES } from "./i18n";
import { useEditHistory } from "../editorKit/useEditHistory";
import { rangeFill } from "../editorKit/rangeFill";
import { tabAfterKey } from "../editorKit/tabKeys";
import { changedInGroup } from "./cardDisplay";

const props = defineProps<EditorViewProps>();
const emit = defineEmits<EditorViewEmits>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const data = computed(() => (isRetouchData(props.selectedResult.data) ? props.selectedResult.data : null));
const adjustments = ref<Adjustments>(data.value ? shownAdjustments(data.value, props.selectedResult.viewState) : { ...NEUTRAL_ADJUSTMENTS });
const geometry = ref<Geometry>(data.value ? shownGeometry(data.value, props.selectedResult.viewState) : { ...NEUTRAL_GEOMETRY });
const filter = ref<Filter | null>(data.value ? shownFilter(data.value, props.selectedResult.viewState) : null);
const masks = ref<Mask[]>(data.value ? shownMasks(data.value, props.selectedResult.viewState) : []);
const showMasks = ref(false);
// The mask being edited: its handles are on the photo and the overlay shows only it.
const selectedMask = ref<number | null>(null);
const maskOverlay = ref<HTMLCanvasElement | null>(null);
// What the saved photo gets: masks in the finished (cropped) frame they are set in.
const finishedTone = computed<Tone>(() => ({ adjustments: adjustments.value, filter: filter.value, masks: masks.value }));
// What the preview paints: while the crop is edited the whole frame shows, so the masks move into it.
const tone = computed<Tone>(() =>
  cropping.value ? { ...finishedTone.value, masks: masksInWholeFrame(masks.value, geometry.value.crop) } : finishedTone.value,
);
// The level grid shows while a geometry slider (straighten or perspective) has focus, to line edges up against, as phone editors do.
const straightening = ref(false);
// Which adjustment slider has focus, so the tilt-shift band can be drawn while one of its sliders is in use.
const focusedAdjustment = ref<AdjustmentName | null>(null);
const cropping = ref(false);
const cropAspect = ref<CropAspectName>("free");

const canvas = ref<HTMLCanvasElement | null>(null);
const image = shallowRef<HTMLImageElement | null>(null);
const original = shallowRef<ImageData | null>(null);
const thumbnail = shallowRef<ImageData | null>(null);
const status = ref<"loading" | "ready" | "failed">("loading");
const showOriginal = ref(false);
const saving = ref(false);
const sent = ref(false);

onMounted(async () => {
  if (!data.value) return;
  try {
    image.value = await loadGrantedImage(data.value.imagePath);
    original.value = previewPixels(image.value);
    thumbnail.value = thumbnailPixels(image.value);
    status.value = "ready";
  } catch (error) {
    console.error("[retouchPhoto]", error);
    status.value = "failed";
  }
});

const schedulePaint = oncePerFrame(() => {
  if (canvas.value && original.value) paintPreview(canvas.value, original.value, tone.value, previewGeometry.value, showOriginal.value);
  if (canvas.value && maskOverlay.value && showsMaskOverlay.value)
    paintMaskOverlay(maskOverlay.value, canvas.value.width, canvas.value.height, overlayMasks.value);
});

// While the crop is edited the whole frame shows, with the crop drawn over it.
const previewGeometry = computed<Geometry>(() => (cropping.value ? { ...geometry.value, crop: FULL_FRAME } : geometry.value));

const showsMaskOverlay = computed(() => showMasks.value && masks.value.length > 0 && !showOriginal.value);
const overlayMasks = computed(() => {
  const chosen = selectedMask.value === null ? undefined : tone.value.masks[selectedMask.value];
  return chosen ? [chosen] : tone.value.masks;
});
const editedMask = computed(() => (selectedMask.value === null ? null : (masks.value[selectedMask.value] ?? null)));
// Handles sit in the finished frame, which is not what shows while the crop is edited.
// The card's brush, not the mask's: it is how the next stroke paints, and is not saved.
const brushTool = ref<BrushTool>({ ...DEFAULT_BRUSH });
const showsMaskHandles = computed(() => editedMask.value !== null && !cropping.value && !showOriginal.value && status.value === "ready");

watch([tone, previewGeometry, showOriginal, original, canvas, showsMaskOverlay, maskOverlay, selectedMask], schedulePaint, { deep: true });

function setMasks(next: Mask[]) {
  masks.value = next;
  sent.value = false;
}

function setMaskShape(shape: MaskShape) {
  setMasks(masks.value.map((mask, index) => (index === selectedMask.value ? { ...mask, shape } : mask)));
}

function setAdjustment(name: AdjustmentName, event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  adjustments.value = { ...adjustments.value, [name]: Number(event.target.value) };
  sent.value = false;
}

function setGeometry(name: GeometryName, event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  geometry.value = { ...geometry.value, [name]: sliderOnScreen(geometry.value, name, Number(event.target.value)) };
  sent.value = false;
}

/** A button's geometry edit, kept at once: unlike a slider there is no later `change` to persist on. */
function editGeometry(next: Partial<Geometry>) {
  geometry.value = { ...geometry.value, ...next };
  sent.value = false;
  persist();
}

// A ratio turned a quarter is its own inverse; one the menu does not offer becomes free.
const TURNED_ASPECT: Partial<Record<CropAspectName, CropAspectName>> = { free: "free", original: "original", square: "square", "16:9": "9:16", "9:16": "16:9" };

function turn(direction: 1 | -1) {
  cropAspect.value = TURNED_ASPECT[cropAspect.value] ?? "free";
  // The perspective is set before the flips, so it turns the way the stored rotation does, not the way the screen does.
  const stored = isMirrored(geometry.value) ? -direction : direction;
  const perspective = turnPerspective(
    { vertical: geometry.value.perspectiveVertical, horizontal: geometry.value.perspectiveHorizontal },
    stored === 1 ? 1 : -1,
  );
  editGeometry({
    rotate: turnedOnScreen(geometry.value, direction),
    crop: turnCrop(geometry.value.crop, direction),
    perspectiveVertical: perspective.vertical,
    perspectiveHorizontal: perspective.horizontal,
  });
}

const flipHorizontally = () => editGeometry({ flipHorizontal: !geometry.value.flipHorizontal, crop: mirrorCropHorizontally(geometry.value.crop) });
const flipVertically = () => editGeometry({ flipVertical: !geometry.value.flipVertical, crop: mirrorCropVertically(geometry.value.crop) });

/** The frame the crop cuts from, in preview pixels: the photo after its quarter turns. */
const frameSize = computed(() => (original.value ? orientedSize(original.value.width, original.value.height, geometry.value.rotate) : { width: 1, height: 1 }));

/** Width / height of the picture as shown: the turned frame, cut to its crop. */
const shownAspect = computed(() => (frameSize.value.width * geometry.value.crop.width) / (frameSize.value.height * geometry.value.crop.height));

const cropLock = computed(() => {
  const ratio = aspectRatio(cropAspect.value, frameSize.value.width, frameSize.value.height);
  return ratio === null ? null : { ratio, frameWidth: frameSize.value.width, frameHeight: frameSize.value.height };
});

function setCrop(rect: CropRect) {
  geometry.value = { ...geometry.value, crop: rect };
  sent.value = false;
}

function chooseAspect(event: Event) {
  const choice = CROP_ASPECTS.find((aspect) => event.target instanceof HTMLSelectElement && aspect.name === event.target.value);
  if (!choice) return;
  cropAspect.value = choice.name;
  if (cropLock.value) editGeometry({ crop: fitAspect(cropLock.value.ratio, frameSize.value.width, frameSize.value.height) });
  else persist();
}

function resetCrop() {
  cropAspect.value = "free";
  editGeometry({ crop: { ...FULL_FRAME } });
}

function setFilter(next: Filter | null) {
  filter.value = next;
  sent.value = false;
}

function keep() {
  emit("updateResult", {
    viewState: {
      ...props.selectedResult.viewState,
      adjustments: { ...adjustments.value },
      geometry: { ...geometry.value },
      filter: filter.value,
      masks: normalizeMasks(masks.value),
    },
  });
}

// The looks kept so far, for undo and redo: each save is one step, so a slider's drag is one.
interface Look {
  adjustments: Adjustments;
  geometry: Geometry;
  filter: Filter | null;
  masks: Mask[];
  cropAspect: CropAspectName;
}
const currentLook = (): Look => ({
  adjustments: adjustments.value,
  geometry: geometry.value,
  filter: filter.value,
  masks: masks.value,
  cropAspect: cropAspect.value,
});
const card = ref<HTMLElement | null>(null);
const history = useEditHistory(data.value ? currentLook() : null, card, {
  // Compared by value: a reset rebuilds all four parts even when they already hold the agent's values.
  same: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  restore: (look) => {
    adjustments.value = look.adjustments;
    geometry.value = look.geometry;
    filter.value = look.filter;
    masks.value = look.masks;
    cropAspect.value = look.cropAspect;
    selectedMask.value = null;
    sent.value = false;
    keep();
  },
});

function persist() {
  history.record(currentLook());
  keep();
}

function resetToAgent() {
  if (!data.value) return;
  adjustments.value = shownAdjustments(data.value, undefined);
  geometry.value = shownGeometry(data.value, undefined);
  filter.value = shownFilter(data.value, undefined);
  masks.value = shownMasks(data.value, undefined);
  selectedMask.value = null;
  cropAspect.value = "free";
  sent.value = false;
  persist();
}

const askedForAuto = ref(false);

// The card measures, the agent decides: the numbers go with the request so the agent weighs them with what it sees.
function askForAuto() {
  if (!data.value || !original.value) return;
  askedForAuto.value = props.sendTextMessage(autoRequestText(data.value.imagePath, photoStats(original.value.data)));
}

function sendToAgent() {
  if (!data.value) return;
  sent.value = props.sendTextMessage(handBackText(data.value.imagePath, adjustments.value, geometry.value, filter.value, masks.value));
}

async function save() {
  if (!data.value || !image.value) return;
  saving.value = true;
  try {
    await saveFullResolution(image.value, finishedTone.value, geometry.value, retouchedFileName(data.value.imagePath));
  } catch (error) {
    console.error(`[retouchPhoto] could not save ${data.value.imagePath}`, error);
  } finally {
    saving.value = false;
  }
}

const formatValue = (name: AdjustmentName): string => formatAdjustment(name, adjustments.value[name]);

const shownDegrees = (name: GeometryName): number => sliderOnScreen(geometry.value, name, geometry.value[name]);
const formatGeometry = (name: GeometryName): string =>
  GEOMETRY_SPECS.find((spec) => spec.name === name)?.unit === "degrees" ? `${shownDegrees(name).toFixed(1)}°` : String(shownDegrees(name));
const GRID_CELLS = 9;

const TILT_SHIFT_SLIDERS: readonly AdjustmentName[] = ["tiltShift", "tiltShiftPosition", "tiltShiftWidth", "tiltShiftAngle"];
const showsTiltShiftGuide = computed(
  () => focusedAdjustment.value !== null && TILT_SHIFT_SLIDERS.includes(focusedAdjustment.value) && !showOriginal.value && !cropping.value,
);

// Light and colour are what a photo most often needs; the rest start folded so the card starts short.
const INITIALLY_OPEN: ReadonlySet<string> = new Set(["light", "colour"]);

// The panel's tabs. Every tab stays mounted (v-show), so a value set in one is never lost by switching.
type Tab = "adjust" | "filters" | "geometry" | "masks";
const TABS: readonly Tab[] = ["adjust", "filters", "geometry", "masks"];
// Ids that tie each tab to its panel; per card, since several cards can be on one Canvas.
const tabIdBase = useId();
const tabId = (tab: Tab): string => `${tabIdBase}-tab-${tab}`;
const panelId = (tab: Tab): string => `${tabIdBase}-panel-${tab}`;
const tabButtons = new Map<Tab, HTMLElement>();
function keepTabButton(tab: Tab, element: unknown) {
  if (element instanceof HTMLElement) tabButtons.set(tab, element);
  else tabButtons.delete(tab);
}
function onTabKey(event: KeyboardEvent, tab: Tab) {
  const next = tabAfterKey(TABS, tab, event.key);
  if (next === null) return;
  event.preventDefault();
  activeTab.value = next;
  tabButtons.get(next)?.focus();
}
const activeTab = ref<Tab>("adjust");
const TAB_LABEL_KEYS: Record<Tab, string> = {
  adjust: "retouchPhoto.tabs.adjust",
  filters: "retouchPhoto.filters.title",
  geometry: "retouchPhoto.tabs.geometry",
  masks: "retouchPhoto.masks.title",
};
const tabLabel = (tab: Tab): string => t(TAB_LABEL_KEYS[tab]);
// A double-click on a slider's name puts that one slider back, as one undo step.
function resetAdjustment(name: AdjustmentName) {
  if (status.value !== "ready" || adjustments.value[name] === NEUTRAL_ADJUSTMENTS[name]) return;
  adjustments.value = { ...adjustments.value, [name]: NEUTRAL_ADJUSTMENTS[name] };
  sent.value = false;
  persist();
}
function resetGeometry(name: GeometryName) {
  if (status.value !== "ready" || geometry.value[name] === NEUTRAL_GEOMETRY[name]) return;
  editGeometry({ [name]: NEUTRAL_GEOMETRY[name] });
}
const adjustmentChanged = (name: AdjustmentName): boolean => adjustments.value[name] !== NEUTRAL_ADJUSTMENTS[name];
const geometryChanged = (name: GeometryName): boolean => geometry.value[name] !== NEUTRAL_GEOMETRY[name];

const SPECS_BY_GROUP = Object.fromEntries(ADJUSTMENT_GROUPS.map((group) => [group, ADJUSTMENT_SPECS.filter((spec) => spec.group === group)]));
const groupChanges = (group: AdjustmentGroup | "geometry"): number => changedInGroup(group, adjustments.value, geometry.value);

const NAMED_ASPECTS: readonly CropAspectName[] = ["free", "original", "square"];
const aspectLabel = (name: CropAspectName): string => (NAMED_ASPECTS.includes(name) ? t(`retouchPhoto.geometry.aspects.${name}`) : name);
</script>

<template>
  <div
    v-if="data"
    ref="card"
    class="ek-root rp-root focus:outline-none"
    tabindex="-1"
    data-testid="retouch-card"
    @keydown="history.onKey"
    @pointerdown.capture="history.focusOnPress"
  >
    <PathBar :image-path="data.imagePath" />
    <div class="ek-toolbar rp-toolbar">
      <button
        type="button"
        data-testid="retouch-auto"
        class="ek-tool rp-auto"
        :disabled="status !== 'ready'"
        :title="askedForAuto ? t('retouchPhoto.autoAsked') : t('retouchPhoto.auto')"
        @click="askForAuto"
      >
        <span class="material-symbols-outlined" aria-hidden="true">auto_fix_high</span
        ><span class="rp-word" aria-hidden="true">{{ t("retouchPhoto.auto") }}</span
        ><span class="ek-sr">{{ askedForAuto ? t("retouchPhoto.autoAsked") : t("retouchPhoto.auto") }}</span>
      </button>
      <span class="ek-divider" aria-hidden="true" />
      <button
        v-if="masks.length > 0"
        type="button"
        data-testid="retouch-show-masks"
        class="ek-tool"
        :aria-pressed="showMasks"
        :disabled="status !== 'ready'"
        :title="masks.map((mask) => mask.name).join(' / ')"
        @click="showMasks = !showMasks"
      >
        <span class="material-symbols-outlined" aria-hidden="true">layers</span
        ><span class="ek-sr">{{ t("retouchPhoto.showMasks", { count: masks.length }) }}</span>
      </button>
      <button
        type="button"
        data-testid="retouch-compare"
        class="ek-tool"
        :aria-pressed="showOriginal"
        :disabled="status !== 'ready'"
        :title="t('retouchPhoto.before')"
        @click="showOriginal = !showOriginal"
      >
        <span class="material-symbols-outlined" aria-hidden="true">compare</span><span class="ek-sr">{{ t("retouchPhoto.before") }}</span>
      </button>
      <span class="ek-divider" aria-hidden="true" />
      <button
        type="button"
        data-testid="retouch-undo"
        class="ek-tool"
        :disabled="!history.undoable.value"
        :title="t('retouchPhoto.undo')"
        @click="history.step('undo')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">undo</span><span class="ek-sr">{{ t("retouchPhoto.undo") }}</span>
      </button>
      <button
        type="button"
        data-testid="retouch-redo"
        class="ek-tool"
        :disabled="!history.redoable.value"
        :title="t('retouchPhoto.redo')"
        @click="history.step('redo')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">redo</span><span class="ek-sr">{{ t("retouchPhoto.redo") }}</span>
      </button>
      <button type="button" data-testid="retouch-reset" class="ek-tool" :title="t('retouchPhoto.reset')" @click="resetToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span><span class="ek-sr">{{ t("retouchPhoto.reset") }}</span>
      </button>
      <span class="ek-divider" aria-hidden="true" />
      <button type="button" data-testid="retouch-send" class="ek-tool" :title="sent ? t('retouchPhoto.sent') : t('retouchPhoto.send')" @click="sendToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">send</span
        ><span class="rp-word" aria-hidden="true">{{ sent ? t("retouchPhoto.sent") : t("retouchPhoto.sendShort") }}</span
        ><span class="ek-sr">{{ sent ? t("retouchPhoto.sent") : t("retouchPhoto.send") }}</span>
      </button>
      <span class="rp-spacer" aria-hidden="true" />
      <button type="button" class="ek-primary" :disabled="status !== 'ready' || saving" @click="save">
        <span class="material-symbols-outlined" aria-hidden="true">download</span><span>{{ saving ? t("retouchPhoto.saving") : t("retouchPhoto.save") }}</span>
      </button>
    </div>
    <p v-if="data.note" class="ek-note border-b border-[var(--ek-border)] px-3 py-2">{{ data.note }}</p>
    <div class="ek-body">
      <div class="ek-stage" data-testid="retouch-stage">
        <p v-if="status === 'loading'" class="ek-note">{{ t("retouchPhoto.loading") }}</p>
        <p v-else-if="status === 'failed'" class="ek-error">{{ t("retouchPhoto.loadFailed", { path: data.imagePath }) }}</p>
        <div v-show="status === 'ready'" class="relative max-w-full">
          <canvas ref="canvas" class="block max-h-[60vh] max-w-full rounded-[3px] object-contain shadow-[0_8px_30px_rgba(0,0,0,0.45)]" />
          <canvas
            v-if="showsMaskOverlay"
            ref="maskOverlay"
            data-testid="retouch-mask-overlay"
            class="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          />
          <div
            v-if="straightening && !showOriginal"
            data-testid="retouch-grid"
            class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
            aria-hidden="true"
          >
            <div v-for="cell in GRID_CELLS" :key="cell" class="border border-white/60" />
          </div>
          <div
            v-if="showsTiltShiftGuide"
            data-testid="retouch-tilt-shift-guide"
            class="pointer-events-none absolute inset-0 overflow-hidden"
            aria-hidden="true"
          >
            <div class="absolute border-y-2 border-dashed border-white/80" :style="tiltShiftGuideStyle(tiltShiftBand(adjustments), shownAspect)" />
          </div>
          <!-- Keyed by the mask, so choosing another one mid-drag ends that drag instead of carrying it onto the new mask. -->
          <BrushCanvas
            v-if="showsMaskHandles && editedMask?.shape.kind === 'brush'"
            :key="selectedMask ?? -1"
            :shape="editedMask.shape"
            :tool="brushTool"
            :aspect="shownAspect"
            :name="editedMask.name"
            @update="setMaskShape"
            @commit="persist"
          />
          <MaskHandles
            v-else-if="showsMaskHandles && editedMask"
            :key="selectedMask ?? -1"
            :shape="editedMask.shape"
            :aspect="shownAspect"
            :name="editedMask.name"
            @update="setMaskShape"
            @commit="persist"
          />
          <CropOverlay
            v-if="cropping && !showOriginal"
            :rect="geometry.crop"
            :lock="cropLock"
            :label="t('retouchPhoto.geometry.cropArea')"
            @update="setCrop"
            @commit="persist"
          />
        </div>
      </div>
      <div class="ek-panel">
        <div class="ek-tabs" role="tablist" :aria-label="t('retouchPhoto.tabs.label')">
          <button
            v-for="tab in TABS"
            :id="tabId(tab)"
            :key="tab"
            :ref="(element) => keepTabButton(tab, element)"
            type="button"
            role="tab"
            class="ek-tab"
            :data-testid="`retouch-tab-${tab}`"
            :aria-selected="activeTab === tab"
            :aria-controls="panelId(tab)"
            :tabindex="activeTab === tab ? 0 : -1"
            @click="activeTab = tab"
            @keydown="onTabKey($event, tab)"
          >
            {{ tabLabel(tab) }}
          </button>
        </div>
        <div v-show="activeTab === 'adjust'" :id="panelId('adjust')" class="ek-tabpanel" role="tabpanel" :aria-labelledby="tabId('adjust')">
          <!-- Each group folds under its heading, so the card starts short; a folded group keeps its values. -->
          <details v-for="group in ADJUSTMENT_GROUPS" :key="group" :open="INITIALLY_OPEN.has(group)" :data-testid="`retouch-fold-${group}`" class="ek-section">
            <summary :data-testid="`retouch-group-${group}`">
              <GroupHeading :name="t(`retouchPhoto.groups.${group}`)" :group="group" :changed="groupChanges(group)" />
            </summary>
            <div class="ek-rows">
              <template v-for="spec in SPECS_BY_GROUP[group]" :key="spec.name">
                <label
                  :for="`retouch-${spec.name}`"
                  class="ek-label rp-label"
                  :class="{ 'rp-changed-label': adjustmentChanged(spec.name) }"
                  :title="t('retouchPhoto.resetSlider')"
                  @dblclick="resetAdjustment(spec.name)"
                  >{{ t(`retouchPhoto.adjustments.${spec.name}`) }}</label
                >
                <input
                  :id="`retouch-${spec.name}`"
                  type="range"
                  :min="spec.min"
                  :max="spec.max"
                  :step="spec.step"
                  :value="adjustments[spec.name]"
                  :style="rangeFill(adjustments[spec.name], spec.min, spec.max, NEUTRAL_ADJUSTMENTS[spec.name])"
                  :disabled="status !== 'ready'"
                  class="ek-range"
                  @input="setAdjustment(spec.name, $event)"
                  @change="persist"
                  @focus="focusedAdjustment = spec.name"
                  @blur="focusedAdjustment = null"
                />
                <span class="ek-value" :class="{ 'rp-changed': adjustmentChanged(spec.name) }">{{ formatValue(spec.name) }}</span>
              </template>
            </div>
          </details>
        </div>
        <div v-show="activeTab === 'filters'" :id="panelId('filters')" class="ek-tabpanel" role="tabpanel" :aria-labelledby="tabId('filters')">
          <FilterRow
            :thumbnail="thumbnail"
            :adjustments="adjustments"
            :geometry="geometry"
            :filter="filter"
            :disabled="status !== 'ready'"
            @update="setFilter"
            @commit="persist"
          />
        </div>
        <div v-show="activeTab === 'geometry'" :id="panelId('geometry')" class="ek-tabpanel" role="tabpanel" :aria-labelledby="tabId('geometry')">
          <details :open="INITIALLY_OPEN.has('geometry')" data-testid="retouch-fold-geometry" class="ek-section">
            <summary data-testid="retouch-group-geometry">
              <GroupHeading :name="t('retouchPhoto.geometry.orientation')" group="geometry" :changed="groupChanges('geometry')" />
            </summary>
            <div class="ek-rows">
              <template v-for="spec in GEOMETRY_SPECS" :key="spec.name">
                <label
                  :for="`retouch-${spec.name}`"
                  class="ek-label rp-label"
                  :class="{ 'rp-changed-label': geometryChanged(spec.name) }"
                  :title="t('retouchPhoto.resetSlider')"
                  @dblclick="resetGeometry(spec.name)"
                  >{{ t(`retouchPhoto.geometry.${spec.name}`) }}</label
                >
                <input
                  :id="`retouch-${spec.name}`"
                  type="range"
                  :min="spec.min"
                  :max="spec.max"
                  :step="spec.step"
                  :value="shownDegrees(spec.name)"
                  :style="rangeFill(shownDegrees(spec.name), spec.min, spec.max)"
                  :disabled="status !== 'ready'"
                  class="ek-range"
                  @input="setGeometry(spec.name, $event)"
                  @change="persist"
                  @focus="straightening = true"
                  @blur="straightening = false"
                />
                <span class="ek-value" :class="{ 'rp-changed': geometryChanged(spec.name) }">{{ formatGeometry(spec.name) }}</span>
              </template>
            </div>
          </details>
          <div class="ek-wrap" role="group" :aria-label="t('retouchPhoto.geometry.orientation')">
            <button type="button" data-testid="retouch-rotate-left" class="ek-btn" :disabled="status !== 'ready'" @click="turn(-1)">
              <span class="material-symbols-outlined" aria-hidden="true">rotate_left</span>{{ t("retouchPhoto.geometry.rotateLeft") }}
            </button>
            <button type="button" data-testid="retouch-rotate-right" class="ek-btn" :disabled="status !== 'ready'" @click="turn(1)">
              <span class="material-symbols-outlined" aria-hidden="true">rotate_right</span>{{ t("retouchPhoto.geometry.rotateRight") }}
            </button>
            <button
              type="button"
              data-testid="retouch-flip-horizontal"
              class="ek-btn"
              :aria-pressed="geometry.flipHorizontal"
              :disabled="status !== 'ready'"
              @click="flipHorizontally"
            >
              <span class="material-symbols-outlined" aria-hidden="true">flip</span>{{ t("retouchPhoto.geometry.flipHorizontal") }}
            </button>
            <button
              type="button"
              data-testid="retouch-flip-vertical"
              class="ek-btn"
              :aria-pressed="geometry.flipVertical"
              :disabled="status !== 'ready'"
              @click="flipVertically"
            >
              <span class="material-symbols-outlined rotate-90" aria-hidden="true">flip</span>{{ t("retouchPhoto.geometry.flipVertical") }}
            </button>
            <button
              type="button"
              data-testid="retouch-crop"
              class="ek-btn"
              :aria-pressed="cropping"
              :disabled="status !== 'ready'"
              @click="cropping = !cropping"
            >
              <span class="material-symbols-outlined" aria-hidden="true">crop</span>{{ t("retouchPhoto.geometry.crop") }}
            </button>
          </div>
          <div v-if="cropping" class="ek-wrap">
            <label for="retouch-crop-aspect" class="ek-label">{{ t("retouchPhoto.geometry.aspect") }}</label>
            <select id="retouch-crop-aspect" class="ek-select" :value="cropAspect" @change="chooseAspect">
              <option v-for="aspect in CROP_ASPECTS" :key="aspect.name" :value="aspect.name">{{ aspectLabel(aspect.name) }}</option>
            </select>
            <button type="button" data-testid="retouch-crop-reset" class="ek-btn" @click="resetCrop">
              <span class="material-symbols-outlined" aria-hidden="true">crop_free</span>{{ t("retouchPhoto.geometry.resetCrop") }}
            </button>
          </div>
        </div>
        <div v-show="activeTab === 'masks'" :id="panelId('masks')" class="ek-tabpanel" role="tabpanel" :aria-labelledby="tabId('masks')">
          <MaskPanel
            :masks="masks"
            :selected="selectedMask"
            :disabled="status !== 'ready'"
            :aspect="shownAspect"
            :tool="brushTool"
            @update="setMasks"
            @select="selectedMask = $event"
            @commit="persist"
            @tool="brushTool = $event"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// The toolbar's grid-ordering control: a button that shows the current mode and opens a menu of all
// three, rather than a button that cycles through them — with three states, a cycle gives no way to
// see the choices or know what the next press does.
//
// Placement, keyboard and dismissal come from AnchoredMenu.
import { computed, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import AnchoredMenu from "./AnchoredMenu.vue";
import type { AnchoredMenuInitialFocus } from "./anchoredMenuFocus";
import LauncherButton from "./LauncherButton.vue";
import { isBuiltInSortMode, sortModeButton, sortModeIcon, sortModeLabel, sortModeOptions } from "./sortModeButton";
import { customOrderOf } from "../../common/gridOrder";
import { useGridOrders } from "../composables/useAppConfig";
import { ANCHORED_MENU_ITEM_CLASS, ANCHORED_MENU_PANEL_CLASS } from "./anchoredMenuClasses";
import type { SortMode } from "./gridTabs";

const props = defineProps<{ mode: SortMode }>();
const emit = defineEmits<{ select: [mode: SortMode] }>();

const { t } = useI18n();
const menu = useTemplateRef<InstanceType<typeof AnchoredMenu>>("menu");
// Opened from the keyboard or the pointer alike, focus lands on the current choice, so the arrow
// keys start from where the user already is.
const INITIAL_FOCUS: AnchoredMenuInitialFocus = "checked";

const gridOrders = useGridOrders();
const options = computed(() => sortModeOptions(gridOrders.value, props.mode));
const labelOf = (mode: SortMode): string => sortModeLabel(mode, gridOrders.value, (builtIn) => t(`sortMenu.modes.${builtIn}.label`));
// A user order has no wording of its own beyond its label, so its second line says where it came from
// — or, for a stored choice the config no longer has, that the cells are in the hand-arranged order.
function detailOf(mode: SortMode): string {
  if (isBuiltInSortMode(mode)) return t(`sortMenu.modes.${mode}.detail`);
  return customOrderOf(mode, gridOrders.value) ? t("sortMenu.custom.detail") : t("sortMenu.custom.missing");
}

const button = computed(() => sortModeButton(props.mode));
const triggerLabel = computed(() => t("sortMenu.trigger", { mode: labelOf(props.mode) }));

function pick(mode: SortMode): void {
  emit("select", mode);
  menu.value?.leave();
}
</script>

<template>
  <AnchoredMenu
    ref="menu"
    item-selector='[role="menuitemradio"]'
    :initial-focus="INITIAL_FOCUS"
    :panel-class="ANCHORED_MENU_PANEL_CLASS"
    testid="sort-mode-menu"
    :label="t('sortMenu.title')"
  >
    <template #trigger="{ open, toggle }">
      <LauncherButton
        :icon="button.icon"
        :title="triggerLabel"
        :label="triggerLabel"
        :active="button.active"
        aria-haspopup="menu"
        :aria-expanded="open"
        @click="toggle"
      />
    </template>
    <button
      v-for="option in options"
      :key="option"
      type="button"
      role="menuitemradio"
      :aria-checked="option === mode"
      :data-testid="`sort-mode-${option}`"
      :class="[ANCHORED_MENU_ITEM_CLASS, option === mode ? 'bg-selected' : '']"
      @click="pick(option)"
    >
      <span class="material-symbols-outlined mt-px text-[16px] text-accent" aria-hidden="true">{{ sortModeIcon(option) }}</span>
      <span class="min-w-0 flex-auto">
        <span class="block text-[13px]">{{ labelOf(option) }}</span>
        <span class="block text-[11px] leading-snug text-dim">{{ detailOf(option) }}</span>
      </span>
      <span v-if="option === mode" class="material-symbols-outlined mt-px text-[16px] text-accent" aria-hidden="true">check</span>
    </button>
  </AnchoredMenu>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import TerminalView from "./Terminal.vue";
import CellShell from "./CellShell.vue";
import { cellShellEvents, cellShellGridProps } from "./cellChromeBinding";
import { isShellLauncher, type CellLauncher } from "./gridTabs";
import { cellSlotKey } from "./cellSlotKey";
import { isThumbnail, type GridCellEmits, type GridCellProps } from "./gridCell";
import { CELL_TERM } from "./cellChromeClasses";
import type { SessionExit } from "../composables/serverMessage";
import { useI18n } from "vue-i18n";
import CellRunAgain from "./CellRunAgain.vue";
import TerminalHistoryButton from "./TerminalHistoryButton.vue";
import RemoteHostGate from "./RemoteHostGate.vue";
import { useRemoteHostStatus } from "../composables/configuredRemoteHosts";
import { onThisMachine } from "./remoteCell";

const { t } = useI18n();

// A grid cell running a configured launch command — any interactive program, run exactly as the
// user wrote it and never inspected. Unlike CommandCell this is PERSISTENT: it
// carries a session id, so it survives a reload and reconnects — but it reports no activity of its own, so its status is only
// running (working) / exited (idle). `launcher.label` names the command in the
// configured launcher list (the server's allowlist); it runs in `cwd`.
//
// The frame, header and chrome buttons come from CellShell, which CommandCell shares.
const props = defineProps<
  GridCellProps & {
    uid: number;
    // The grid cell's own id, which its terminal connection is filed under (cellSlotKey.ts).
    cellId: string;
    launcher: CellLauncher;
    session: string | null;
    // The user has just opened that session here (gridTabs Cell.opened).
    opened?: boolean;
    cwd: string | null;
    // The remote host this launcher runs on (#3506), or null for this machine. See remoteCell.ts.
    remoteHost?: string | null;
    // Manual sort mode: show move buttons to swap this cell with its neighbour.
    reorderable?: boolean;
  }
>();
const thumbnail = computed(() => isThumbnail(props));
const emit = defineEmits<
  GridCellEmits & {
    // The server-assigned session id, so the parent persists it for reconnect.
    (e: "session", id: string): void;
  }
>();

const shellEvents = cellShellEvents(emit);
const gridProps = cellShellGridProps(props, thumbnail);

// connectKey bump re-launches after the process exits (relaunch button).
const connectKey = ref(0);
const termRef = ref<InstanceType<typeof TerminalView>>();
const finished = ref(false);

// The path menu acts on this machine's directory of that name, so a remote launcher offers none.
const localCwd = computed(() => onThisMachine(props.remoteHost, props.cwd));
const localSession = computed(() => onThisMachine(props.remoteHost, props.session));
const hostStatus = useRemoteHostStatus(props.remoteHost);
const target = computed(() => (isShellLauncher(props.launcher) ? { shell: true as const } : { index: props.launcher.index, label: props.launcher.label }));

// Running counts as "working"; once the process exits it's idle (never "waiting").
watch(finished, (done) => emit("status", done ? "idle" : "working"), { immediate: true });

function onSession(id: string) {
  emit("session", id);
}
function onExit(_exitCode: number | null, { closedOnRequest }: SessionExit) {
  finished.value = true;
  if (!closedOnRequest) return;
  // The server has ended it already: let go of the terminal first, or the grid would end it once more.
  termRef.value?.release();
  emit("close");
}
function relaunch() {
  finished.value = false;
  connectKey.value++;
}
</script>

<template>
  <CellShell
    v-bind="gridProps"
    :cwd="localCwd"
    :finished="finished"
    :idle-title="t('tips.cell.exited')"
    icon="rocket_launch"
    :label="launcher.label"
    move-noun="launcher"
    :slot-key="cellSlotKey(cellId)"
    :session-id="session"
    v-on="shellEvents"
    @path-problem="(message) => void termRef?.showHint(message, 'folder_open')"
  >
    <template #actions>
      <CellRunAgain :remote-host="remoteHost" :finished="finished" :tip="t('tips.cell.relaunch')" :label="t('tips.cell.relaunch')" @again="relaunch" />
    </template>
    <RemoteHostGate :remote-host="remoteHost" :status="hostStatus">
      <TerminalView
        ref="termRef"
        class="cell-term"
        :class="CELL_TERM"
        :persist-key="cellSlotKey(cellId)"
        :session-id="session"
        :opened="opened"
        :connect-key="connectKey"
        :cwd="cwd"
        :launcher="target"
        :outputs-menu="true"
        :remote-host="remoteHost ?? null"
        :expanded="expanded"
        :zoomed="zoomed"
        :hide-header="thumbnail"
        :path-menu-picker="!thumbnail"
        @session="onSession"
        @exit="onExit"
      >
        <template #header-actions>
          <TerminalHistoryButton
            v-if="localSession"
            :session-id="localSession"
            :running="!finished"
            :read-browser-buffer="() => termRef?.readOutput({ joinWrapped: true }) ?? ''"
          />
        </template>
      </TerminalView>
    </RemoteHostGate>
  </CellShell>
</template>

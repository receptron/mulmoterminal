<script setup lang="ts">
import RemoteHostGone from "./RemoteHostGone.vue";
import { mayConnect, type RemoteHostStatus } from "./remoteHostStatus";

// Where a cell's terminal goes, for a program that may run on a remote host (#3506): a notice once the host is no
// longer configured, the terminal (the slot) once it may connect, and nothing while the host list has not answered.
defineProps<{
  remoteHost?: string | null | undefined;
  status: RemoteHostStatus;
}>();
</script>

<template>
  <RemoteHostGone v-if="remoteHost && status === 'gone'" :host="remoteHost" />
  <slot v-else-if="mayConnect(status)" />
</template>

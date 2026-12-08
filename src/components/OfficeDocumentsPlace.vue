<script setup lang="ts">
// The office's documents as a place: on screen while its address is, drawn over the conversation
// it leads back to (plans/feat-office-toolbar-switch.md).
import { computed } from "vue";
import { useRoute } from "vue-router";
import { router } from "../router";
import { OFFICE_DOCUMENTS_PLACE, OFFICE_ROUTE } from "../composables/officeMode";
import OfficeDocuments from "./OfficeDocuments.vue";

const route = useRoute();
const shown = computed(() => route.name === OFFICE_DOCUMENTS_PLACE);
// A document was opened, or a new conversation started: both are continued in the office's chat.
const showChat = (): void => void router.push({ name: OFFICE_ROUTE });
</script>

<template>
  <OfficeDocuments v-if="shown" @close="showChat" />
</template>

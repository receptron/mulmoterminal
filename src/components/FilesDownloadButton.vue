<script setup lang="ts">
import { useI18n } from "vue-i18n";
import FilesToolbarButton from "./FilesToolbarButton.vue";

const emit = defineEmits<{ download: [] }>();
const { t } = useI18n();
</script>

<template>
  <FilesToolbarButton icon="download" :label="t('filesRowMenu.downloadTip')" test-id="files-download" @click="emit('download')" />
</template>

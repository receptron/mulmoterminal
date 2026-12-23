<script setup lang="ts">
// Why "Add" is off, when the reason is a limit: the list is full, or what was typed is too long.
import { useI18n } from "vue-i18n";
import type { ListLimit } from "../settingsValidators";

defineProps<{ limit: ListLimit | null }>();
const { t } = useI18n();
</script>

<template>
  <!-- Always there: a screen reader announces what a live region gains, not one that arrives filled. -->
  <div role="status">
    <p v-if="limit" class="mb-0 mt-1 text-[11px]" :class="limit.over === 'full' ? 'text-dim' : 'text-err-text'" data-testid="list-limit">
      {{ t(`settings.common.limits.${limit.over}`, { max: limit.max }) }}
    </p>
  </div>
</template>

<script setup lang="ts">
// Where the user says what they want done (#4361).
import { computed, useId } from "vue";
import { useI18n } from "vue-i18n";
import { MAX_REQUEST_CHARS, readRequestText } from "../../../common/workRequest";
import { sendWorkRequest, workRequest } from "../../composables/workRequest";

const { t } = useI18n();
const [boxId, noteId] = [useId(), useId()];
const isSendable = computed(() => !workRequest.isSending && readRequestText(workRequest.text) !== null);
</script>

<template>
  <form class="flex flex-col gap-2" data-testid="request-box" @submit.prevent="sendWorkRequest">
    <label :for="boxId" class="text-[16px] font-[650] text-fg">{{ t("overview.request.title") }}</label>
    <textarea
      :id="boxId"
      v-model="workRequest.text"
      rows="3"
      :maxlength="MAX_REQUEST_CHARS"
      :readonly="workRequest.isSending"
      :placeholder="t('overview.request.placeholder')"
      :aria-describedby="noteId"
      class="w-full resize-y rounded-md border border-border bg-base px-3 py-2 text-[14px] text-fg placeholder:text-dim"
      data-testid="request-text"
    />
    <div class="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        :disabled="!isSendable"
        data-testid="request-send"
        class="cursor-pointer rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover disabled:cursor-default disabled:opacity-50"
      >
        {{ t(workRequest.isSending ? "overview.request.sending" : "overview.request.send") }}
      </button>
      <span :id="noteId" class="min-w-0 flex-1 text-[12px] text-dim">{{ t("overview.request.note") }}</span>
    </div>
    <p
      v-if="workRequest.outcome"
      class="m-0 text-[13px]"
      :class="workRequest.outcome === 'sent' ? 'text-secondary' : 'text-err-text'"
      role="status"
      data-testid="request-outcome"
    >
      {{ t(`overview.request.${workRequest.outcome}`) }}
    </p>
  </form>
</template>

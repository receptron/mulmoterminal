import { computed, ref, type ComputedRef } from "vue";

const adopted = ref(false);

/** Whether this page has the settings the server holds. Until then each one here is only its default,
 *  and an edit that sends a whole value built from it would replace what the file has. */
export const configAdopted: ComputedRef<boolean> = computed(() => adopted.value);

export const noteConfigAdopted = (): void => {
  adopted.value = true;
};

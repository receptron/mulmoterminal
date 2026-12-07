import { ref, type Ref } from "vue";

// Copying a text to the clipboard, and for a moment afterwards, that it was copied.

const COPIED_NOTICE_MS = 1500;

export function useCopied(): { copied: Ref<boolean>; copy: (text: string) => Promise<void> } {
  const copied = ref(false);
  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      copied.value = true;
      setTimeout(() => (copied.value = false), COPIED_NOTICE_MS);
    } catch (error) {
      console.error("[editVideo] could not copy to the clipboard", error);
    }
  }
  return { copied, copy };
}

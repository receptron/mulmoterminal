// A file dropped on (or chosen for) the office chat: where the drag is, the upload, and what came
// back. One file at a time: a second file starts over, and the first one's answer is then ignored.
import { onBeforeUnmount, ref, type Ref } from "vue";
import type { AttachmentUploadResponse } from "../../common/officeAttachment";
import { dragCarriesFiles } from "../components/dropPaths";
import type { RawFileResult } from "../components/dropUpload";
import { uploadOfficeAttachment } from "../components/officeAttachUpload";
import { dragTypesOf } from "./useFileDropGuard";

export type OfficeDropState =
  { phase: "idle" } | { phase: "uploading"; name: string } | { phase: "saved"; name: string; path: string } | { phase: "failed"; status: number | null };

type Upload = (file: File) => Promise<RawFileResult<AttachmentUploadResponse>>;

export interface OfficeChatDrop {
  state: Ref<OfficeDropState>;
  dragging: Ref<boolean>;
  /** For `v-on` on the element the files are dropped on. */
  handlers: Record<"dragenter" | "dragover" | "dragleave" | "drop", (event: DragEvent) => void>;
  put: (file: File) => Promise<void>;
  /** For `:ref` on the hidden file input, kept in the document: a detached one is not opened by every browser. */
  bindFileInput: (el: unknown) => void;
  choose: () => void;
  picked: () => void;
  dismiss: () => void;
}

export function useOfficeChatDrop(upload: Upload = uploadOfficeAttachment): OfficeChatDrop {
  const state = ref<OfficeDropState>({ phase: "idle" });
  let generation = 0;
  const put = async (file: File): Promise<void> => {
    generation += 1;
    const mine = generation;
    state.value = { phase: "uploading", name: file.name };
    const result = await upload(file);
    if (mine !== generation) return;
    state.value = result.ok ? { phase: "saved", name: file.name, path: result.answer.absolutePath } : { phase: "failed", status: result.status };
  };
  const dismiss = (): void => {
    generation += 1;
    state.value = { phase: "idle" };
  };
  const fileInput = ref<HTMLInputElement | null>(null);
  const picked = (): void => {
    const file = fileInput.value?.files?.[0];
    // Cleared so choosing the same file again still fires a change.
    if (fileInput.value) fileInput.value.value = "";
    if (file) void put(file);
  };
  const zone = useDragZone((file) => void put(file));
  const bindFileInput = (el: unknown): void => {
    fileInput.value = el instanceof HTMLInputElement ? el : null;
  };
  return { state, dragging: zone.dragging, handlers: zone.handlers, put, bindFileInput, choose: () => fileInput.value?.click(), picked, dismiss };
}

// Entering and leaving are counted because the pointer crossing a child fires both, which would
// make a plain flag flicker. A drag that ends elsewhere (released outside, Escape) never leaves,
// so the window's own drop and dragend reset it.
function useDragZone(onFile: (file: File) => void): Pick<OfficeChatDrop, "dragging" | "handlers"> {
  const dragging = ref(false);
  let entered = 0;
  const reset = (): void => {
    entered = 0;
    dragging.value = false;
  };
  const carriesFiles = (event: DragEvent): boolean => dragCarriesFiles(dragTypesOf(event));
  window.addEventListener("drop", reset);
  window.addEventListener("dragend", reset);
  onBeforeUnmount(() => {
    window.removeEventListener("drop", reset);
    window.removeEventListener("dragend", reset);
  });
  const handlers: OfficeChatDrop["handlers"] = {
    dragenter: (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      entered += 1;
      dragging.value = true;
    },
    dragover: (event) => {
      if (carriesFiles(event)) event.preventDefault();
    },
    // Not gated on the drag's types: some browsers drop "Files" from them as the pointer leaves the
    // window, and the overlay would stay up. Only a drag counted on entry gets here with entered > 0.
    dragleave: () => {
      if (entered === 0) return;
      entered -= 1;
      if (entered === 0) dragging.value = false;
    },
    drop: (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      reset();
      const file = event.dataTransfer?.files[0];
      if (file) onFile(file);
    },
  };
  return { dragging, handlers };
}

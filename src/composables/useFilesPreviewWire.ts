// The Files pane's side of the Markdown Preview's wire: where the reader is, what to open, and which
// code block to show (#2157, #2268, #2615). Preview is an iframe the pane cannot read into, so all of it
// arrives by message from the document's own reporter.
import { onBeforeUnmount, onMounted, useTemplateRef, type ComputedRef, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useMdPreviewScroll, type MdPreviewScroll } from "./useMdPreviewScroll";
import type { FilePreviewKind } from "../components/filePreviewKind";
import { openLinksFromPage } from "../utils/htmlPageLinks";

/** The parts of the open file the wire reads. */
interface PreviewedFile {
  openPath: Ref<string | null>;
  previewKind: ComputedRef<FilePreviewKind | null>;
  previewScrollTop: Ref<number>;
  previewToken: ComputedRef<string | null>;
}

interface PreviewHost {
  cwd: () => string | null;
  /** Whether the Preview frame is on screen. */
  frameShown: () => boolean;
}

/** Called from setup: the frame is the template's `ref="previewFrame"`. */
export function useFilesPreviewWire(file: PreviewedFile, openLink: (href: string) => void, { cwd, frameShown }: PreviewHost): MdPreviewScroll {
  const { t } = useI18n();
  const previewFrame = useTemplateRef<HTMLIFrameElement>("previewFrame");
  const frameShowing = (kind: FilePreviewKind): HTMLIFrameElement | null => (file.previewKind.value === kind ? previewFrame.value : null);
  // An HTML page's external links, on a wire of their own (#4415), while the page is on screen. Which page
  // is in the frame is not asked: a browser tab is all any of them can ask for.
  let stopOpeningLinks = (): void => {};
  onMounted(() => {
    stopOpeningLinks = openLinksFromPage(() => (frameShown() ? frameShowing("html") : null));
  });
  onBeforeUnmount(() => stopOpeningLinks());
  // The wire hears the frame only while a MARKDOWN document was put in it: that document's one script
  // is the server's nonce'd reporter. An HTML page runs its own scripts and could ask the host to open
  // another file (#2269 review), so while one is up this wire hears no frame at all.
  // Which DOCUMENT is in the frame is settled by the token its reporter stamps (#2515): a Markdown file
  // nobody sanitised can navigate its own frame elsewhere, and that page never had the token.
  return useMdPreviewScroll(
    () => frameShowing("markdown"),
    file.previewScrollTop,
    openLink,
    () => file.previewToken.value,
    { cwd, openPath: () => file.openPath.value, label: () => t("previewCodeCopy.button"), diagramSourceLabel: () => t("previewCodeCopy.diagramSource") },
  );
}

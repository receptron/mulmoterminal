// Download in the Files pane: the save itself is filesDownload.ts; this is where its refusal is shown.
import type { Ref } from "vue";
import { useI18n } from "vue-i18n";
import { downloadFile, fileDownloadUrl } from "../components/filesDownload";

export interface FileDownload {
  /** Saves a file on disk, from the server it is on, to the device this browser runs on. */
  download: (pathRel: string) => Promise<void>;
  /** The pane is leaving this root: a refusal shown or still to come says nothing about the next one.
   *  A save already asked for goes on. */
  forgetRefusals: () => void;
}

/** `error` is the pane's one error line, which other actions write to as well. */
export function useFileDownload(cwd: () => string | null, host: () => string | null, error: Ref<string | null>): FileDownload {
  const { t } = useI18n();
  const shown = { message: "" };
  const latestAttempt = new Map<string, symbol>();
  // Only this download's own line: another action's error is not settled here.
  const clearOwnError = (): void => {
    if (error.value === shown.message) error.value = null;
  };
  const download = async (pathRel: string): Promise<void> => {
    clearOwnError();
    const attempt = Symbol(pathRel);
    latestAttempt.set(pathRel, attempt);
    const reason = await downloadFile(fileDownloadUrl(cwd(), pathRel, host()));
    if (latestAttempt.get(pathRel) !== attempt) return; // a later try speaks for it, or the root was left
    latestAttempt.delete(pathRel);
    if (reason === null) return;
    shown.message = t("filesRowMenu.downloadFailed", { path: pathRel, error: reason });
    error.value = shown.message;
  };
  const forgetRefusals = (): void => {
    latestAttempt.clear();
    clearOwnError();
  };
  return { download, forgetRefusals };
}

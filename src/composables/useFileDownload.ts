// Download in the Files pane: the save itself is filesDownload.ts; this is where its refusal is shown.
import type { Ref } from "vue";
import { useI18n } from "vue-i18n";
import { downloadFile, fileDownloadUrl } from "../components/filesDownload";

/** Saves a file on disk, from the server it is on, to the device this browser runs on. `error` is the
 *  pane's one error line, which other actions write to as well. */
export function useFileDownload(cwd: () => string | null, host: () => string | null, error: Ref<string | null>): (pathRel: string) => Promise<void> {
  const { t } = useI18n();
  const shown = { message: "" };
  const latestAttempt = new Map<string, symbol>();
  return async (pathRel) => {
    // Only this download's own line: another action's error is not settled by a retry here.
    if (error.value === shown.message) error.value = null;
    const attempt = Symbol(pathRel);
    latestAttempt.set(pathRel, attempt);
    const asked = { cwd: cwd(), host: host() };
    const reason = await downloadFile(fileDownloadUrl(asked.cwd, pathRel, asked.host));
    if (latestAttempt.get(pathRel) !== attempt) return; // a later try of the same file speaks for it
    latestAttempt.delete(pathRel);
    // A refusal from a root the pane has left says nothing about the one on screen.
    if (reason === null || cwd() !== asked.cwd || host() !== asked.host) return;
    shown.message = t("filesRowMenu.downloadFailed", { path: pathRel, error: reason });
    error.value = shown.message;
  };
}

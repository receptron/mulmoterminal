const REVOKE_DELAY_MS = 1000;

/** `blob` handed to the browser as a download named `fileName`. */
export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoking in the same task can cancel the download before WebKit has started reading the blob.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

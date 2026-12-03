// `view.page`, answered in the preview: the older rows of a capped index, a batch at a time.
//
// Read with the author's own credentials, as every preview read is, and through the same request
// the page's projection makes — so a page is never handed a row the published one could not fetch.
import { sharedAppContext } from "./context.js";
import { inCapOrder, previewSharedApp, readerFor, readUncapped } from "./preview.js";
import { pageAfter, pagedRequest, type PreviewPageAnswer } from "./previewPaging.js";

/** `key` is `previewPageKey(audience, id)`: WHICH page asked, since two pages can read one
 *  collection under different projections. A refused read is "nobody looked", never an empty page. */
export async function previewPage(root: string, ask: { key: string; cid: string; after?: string | undefined }): Promise<PreviewPageAnswer> {
  const context = await sharedAppContext(root);
  if (!context.ok) return { ok: false };
  const preview = await previewSharedApp(root);
  if (!preview.ok) return { ok: false };
  const asked = pagedRequest(preview.requests, ask.key, ask.cid);
  if (asked === null) return { ok: false };
  const { handle } = context;
  const rows = await readUncapped(handle, preview.aid, asked.want, await readerFor(handle, preview.aid)).catch(() => null);
  if (rows === null) return { ok: false };
  return pageAfter(inCapOrder(asked.cap.field, rows), asked.cap.rows, ask.after);
}

// The pages a headless run mounts, each handed exactly what the pane hands it — so an author whose
// page behaves differently under the two is never looking at a difference this repository invented.
import { previewPageKey, type SharedAppPreview } from "../../../common/sharedAppPreview.js";
import type { HeadlessPageInput } from "./headlessPreview.js";

export const headlessInputsOf = (preview: Pick<SharedAppPreview, "pages" | "datasets" | "own" | "submit">): HeadlessPageInput[] =>
  preview.pages.map((page) => ({
    id: page.id,
    audience: page.audience,
    html: page.html,
    datasets: preview.datasets[previewPageKey(page.audience, page.id)] ?? {},
    ...(page.viewer === undefined ? {} : { viewer: page.viewer }),
    ...(page.seats === undefined ? {} : { seats: page.seats }),
    // The same rows the pane sends, so a page asking "have I registered?" gets the same answer.
    own: preview.own,
    submit: Object.keys(preview.submit).length > 0 ? preview.submit : null,
  }));

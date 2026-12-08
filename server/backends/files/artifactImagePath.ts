// What `GET /artifacts/images/<rest>` may name: a picture, video or sound inside the workspace's
// `artifacts/images` folder. The shared markdown renderer (`resolveImageSrc` in
// @mulmoclaude/markdown-utils) turns every `artifacts/images/...` reference into this URL, because
// MulmoClaude mounts that folder there; the extensions are MulmoClaude's IMAGE_EXT_RE, so a file one
// app shows the other does too.

export const ARTIFACT_IMAGES_DIR = "artifacts/images";

const SERVED_EXT_RE = /\.(png|jpe?g|webp|gif|svg|mp4|webm|mov|m4v|ogv|mp3|ogg|oga|wav|m4a|aac)$/i;

// A dot segment is refused whole rather than normalised: `..` would climb out of the folder, and a
// leading dot names a dotfile, which MulmoClaude's mount refuses too. A `\` is refused rather than
// split on: Windows reads it as a separator and POSIX as a name, so either reading would serve here
// what the raw route serves under the other.
const isPlainSegment = (segment: string): boolean => segment !== "" && !segment.startsWith(".") && !/[\0\\]/u.test(segment);

/** The workspace-relative path `rest` (the decoded URL tail after the mount) names, or null when it
 *  is not a served media file plainly inside the folder. */
export function artifactImageRelPath(rest: string): string | null {
  const segments = rest.split("/");
  if (!SERVED_EXT_RE.test(rest) || !segments.every(isPlainSegment)) return null;
  return [ARTIFACT_IMAGES_DIR, ...segments].join("/");
}

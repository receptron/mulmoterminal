import type { OpensFiles } from "../../common/opensFiles.js";

/** A photo from the file tree's right-click menu (#3838), opened as it is: no adjustment yet. */
export const OPENS_FILES: OpensFiles = {
  extensions: [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".bmp"],
  pathArgument: "imagePath",
  arguments: { adjustments: {} },
};

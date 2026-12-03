import type { OpensFiles } from "../../common/opensFiles.js";

/** A video from the file tree's right-click menu (#3840): no clips given, so the card opens the whole video. */
export const OPENS_FILES: OpensFiles = {
  extensions: [".mp4", ".webm", ".mov"],
  pathArgument: "videoPath",
  arguments: {},
};

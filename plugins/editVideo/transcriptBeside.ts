// The transcript mulmorecast keeps beside a video, `<dir>/<name>.transcript.json`, worked out without `node:path` so the
// card can tell which transcript the server will take a line fix for. A path spelled differently from the server's
// only hides the fix, which is the safe way to be wrong.

const TRANSCRIPT_SUFFIX = ".transcript.json";

/** The name `path.parse` gives: the last part without its last extension, a leading dot not counting as one. */
function baseName(file: string): string {
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}

export function transcriptBeside(videoPath: string): string | null {
  const video = videoPath.trim();
  const cut = Math.max(video.lastIndexOf("/"), video.lastIndexOf("\\"));
  const name = baseName(video.slice(cut + 1));
  if (cut < 0 || name === "") return null;
  return `${video.slice(0, cut + 1)}${name}${TRANSCRIPT_SUFFIX}`;
}

/** Whether a line of this transcript can be fixed: only the one beside the video takes a fix. */
export const isFixableTranscript = (videoPath: string | null, transcriptPath: string | undefined): boolean =>
  videoPath !== null && transcriptPath !== undefined && transcriptBeside(videoPath) === transcriptPath;

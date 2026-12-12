import type { Request, Response } from "express";
import { stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expandTilde, realpathOr } from "../../files/pathContainment.js";
import { MAX_PATH_LENGTH } from "../../../plugins/retouchPhoto/imagePath.js";
import { checkVideoPath } from "../../../plugins/editVideo/videoPath.js";

// The video a card's request names: an absolute path, as the file grant takes, to a file that exists.

export const isRegularFile = async (filePath: string): Promise<boolean> => {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
};

/** An absolute path (or `~/`) as written, when it names a regular file. */
export function absolutePath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw === "" || raw.length > MAX_PATH_LENGTH) return null;
  const expanded = expandTilde(raw, os.homedir());
  return path.isAbsolute(expanded) ? expanded : null;
}

/** An absolute path (or `~/`) to a regular file, as its real path: one video, one job, however it is spelled. */
export async function existingFile(raw: unknown): Promise<string | null> {
  const given = absolutePath(raw);
  return given !== null && (await isRegularFile(given)) ? realpathOr(given) : null;
}

/** As `existingFile`, and of a type the card plays: a route that writes beside a video never takes any other file for one. */
export async function existingVideo(raw: unknown): Promise<string | null> {
  const checked = checkVideoPath(raw);
  return checked.ok ? existingFile(checked.videoPath) : null;
}

export const badVideoPath = (res: Response): void => {
  res.status(400).json({ error: "`videoPath` must be an absolute path to a video that exists" });
};

/** The video `?videoPath=` names, or null once a 400 has answered a request naming none. */
export async function requireQueryVideo(req: Request, res: Response): Promise<string | null> {
  const videoPath = await existingVideo(req.query.videoPath);
  if (videoPath === null) badVideoPath(res);
  return videoPath;
}

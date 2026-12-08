// GET /artifacts/images/<rest> — the URL the shared markdown renderer gives an image saved under
// `artifacts/images/`, which MulmoClaude serves from a mount of that name. Without it a document
// presented here showed every such image broken (#3925).
//
// It serves nothing `/api/files/raw` does not: the same containment in the workspace (a `..` or a
// link out is refused) and the same bytes and headers, narrowed to media files in that one folder.
import os from "node:os";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { resolveContained } from "../../files/pathContainment.js";
import { artifactImageRelPath, ARTIFACT_IMAGES_DIR } from "./artifactImagePath.js";
import { sendRawFile } from "./sendRawFile.js";

const ROUTE = new RegExp(`^/${ARTIFACT_IMAGES_DIR}/(.+)`);

export function mountArtifactImagesRoute(app: Express, deps: { workspace: string }): void {
  const root = path.resolve(deps.workspace);
  app.get(ROUTE, (req: Request, res: Response) => {
    const rel = artifactImageRelPath(req.params[0] ?? "");
    const contain = () => (rel === null ? null : resolveContained(root, rel, os.homedir()));
    const abs = contain();
    if (rel === null || abs === null) {
      res.status(404).json({ error: "not found" });
      return;
    }
    sendRawFile(req, res, abs, rel, contain);
  });
}

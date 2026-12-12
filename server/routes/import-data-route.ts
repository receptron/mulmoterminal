// Host tool dispatch: importData (#3986). Its own module for plugin-routes.ts's line budget; mounted
// with the other host-tool routes, ahead of the /api/plugin/:toolName catch-all. The key is read from
// the same file Settings writes; only key() is used here, so this store never writes.
import path from "node:path";
import type { Express } from "express";
import { messageOf } from "../errors.js";
import { artifactsFileOps, artifactsRoot } from "../backends/plugins/artifacts.js";
import { createDataSourceKeyStore } from "../config/data-source-keys.js";
import { IMPORT_DATA_TOOL_NAME, runImportData } from "../infra/tools/import-data-tool.js";

const saveArtifact = async (relativePath: string, text: string): Promise<string> => {
  await artifactsFileOps.write(relativePath, text);
  return path.join(artifactsRoot(), relativePath);
};

export function mountImportDataRoute(app: Express): void {
  const store = createDataSourceKeyStore();
  app.post(`/api/plugin/${IMPORT_DATA_TOOL_NAME}`, async (req, res) => {
    try {
      return res.json({ message: await runImportData(req.body, { key: store.key, saveArtifact }) });
    } catch (err) {
      // An unreachable source or an unwritable workspace is the agent's to explain, so it goes back as the message.
      console.error(`[${IMPORT_DATA_TOOL_NAME}] dispatch failed: ${messageOf(err)}`);
      return res.json({ message: `${IMPORT_DATA_TOOL_NAME} failed: ${messageOf(err)}` });
    }
  });
}

// The answer of a ShapeScript export tool, with the saved file's path made absolute: sessions run in
// per-project directories, where the package's workspace-relative path names nothing.
import path from "node:path";
import { toArtifactsRelative } from "@gui-chat-plugin/shapescript";
import { artifactsRoot } from "../../backends/plugins/artifacts.js";

export interface ExportedFile {
  message: string;
  filePath: string;
}

export function withAbsolutePath({ filePath, message }: ExportedFile): ExportedFile {
  const absolute = path.join(artifactsRoot(), ...toArtifactsRelative(filePath).split("/"));
  return {
    // A function, because `$` in a replacement string is special and a path may hold one.
    message: message.replace(filePath, () => absolute),
    filePath: absolute,
  };
}

import path from "node:path";

// The macOS app keeps its binary inside the bundle, off PATH; Homebrew's cask links only `soffice`.
const MAC_APP_BINARY = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
const BINARY_NAMES = ["soffice", "libreoffice"] as const;

/** Where LibreOffice may be, most likely first: each PATH directory in order, then the macOS app. */
export function libreOfficeCandidates(pathEnv: string | undefined, platform: NodeJS.Platform): string[] {
  const separator = platform === "win32" ? ";" : ":";
  const dirs = (pathEnv ?? "").split(separator).filter((dir) => dir !== "");
  const onPath = dirs.flatMap((dir) => BINARY_NAMES.map((name) => path.join(dir, name)));
  return platform === "darwin" ? [...onPath, MAC_APP_BINARY] : onPath;
}

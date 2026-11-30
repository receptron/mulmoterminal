// Which server code the launcher runs. A git checkout carries the TypeScript source and runs it
// through tsx, so a pull needs no build to take effect; the published package ships only the
// compiled build/ and runs it under plain Node. The source's presence is the test, because only a
// checkout has it — `files` in package.json leaves it out of the package.
import { join } from "node:path";

/**
 * @param {string} pkgDir the package directory (the checkout, or node_modules/mulmoterminal)
 * @param {(file: string) => boolean} hasFile
 */
export function serverLaunch(pkgDir, hasFile) {
  const fromSource = hasFile(join(pkgDir, "server", "index.ts"));
  return {
    fromSource,
    loaderArgs: fromSource ? ["--import", "tsx"] : [],
    /** @param {string} name a module under server/, without extension, e.g. "cli-init" */
    script: (name) => (fromSource ? join(pkgDir, "server", `${name}.ts`) : join(pkgDir, "build", "server", `${name}.js`)),
  };
}

// `yarn typecheck`: runs `vue-tsc -b` on each project the root tsconfig.json references, one process
// per project. A single `vue-tsc -b` over all of them keeps the earlier projects' memory while it
// checks the later ones, and outgrew Node's default heap; one at a time, the peak is one
// project's. Every project is checked even after one fails, as -b did. Extra arguments (such as --force) are passed to every run.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import ts from "typescript";
import { referencedProjects } from "./typecheck-projects.mjs";

const ROOT_CONFIG = "tsconfig.json";
const vueTsc = createRequire(import.meta.url).resolve("vue-tsc/bin/vue-tsc.js");

function readRootConfig() {
  const { config, error } = ts.readConfigFile(ROOT_CONFIG, ts.sys.readFile);
  if (error) {
    throw new Error(`could not read ${ROOT_CONFIG}: ${ts.flattenDiagnosticMessageText(error.messageText, "\n")}`);
  }
  return config;
}

function check(project, extraArgs) {
  const run = spawnSync(process.execPath, [vueTsc, "-b", project, ...extraArgs], { stdio: "inherit" });
  if (run.error) {
    throw new Error(`could not run vue-tsc on ${project}: ${run.error.message}`);
  }
  return run.status ?? 1;
}

function main() {
  const extraArgs = process.argv.slice(2);
  const failed = referencedProjects(readRootConfig()).filter((project) => check(project, extraArgs) !== 0);
  if (failed.length > 0) {
    console.error(`typecheck: errors in ${failed.join(", ")}`);
    process.exit(1);
  }
}

main();

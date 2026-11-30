// Compiles the server into build/ so it runs under plain Node (#3677), then copies beside it the
// files the compiled code loads by location but tsc does not emit: bin/'s plain JS (the server
// imports from ../bin) and the local plugins' entry shims and manifest.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "build");
const CONFIG = path.join(ROOT, "tsconfig.build-server.json");
const PLUGINS_DIR = path.join(ROOT, "plugins");
const PLUGIN_SHIMS = ["definition.js", "server.js"];
const BIN_RUNTIME = /\.(js|json)$/;

const localPluginNames = () => {
  const manifest = JSON.parse(readFileSync(path.join(PLUGINS_DIR, "plugins.json"), "utf8"));
  return Array.isArray(manifest.local) ? manifest.local.filter((name) => typeof name === "string") : [];
};

// The TypeScript modules a plugin's shims re-export, which pull in the rest of its server graph.
const pluginEntries = (name) =>
  PLUGIN_SHIMS.flatMap((shim) => {
    const dir = path.join(PLUGINS_DIR, name);
    const source = readFileSync(path.join(dir, shim), "utf8");
    return ts.preProcessFile(source, true, true).importedFiles.map((imported) => path.join(dir, imported.fileName.replace(/\.js$/, ".ts")));
  });

const readConfig = () => {
  const { config, error } = ts.readConfigFile(CONFIG, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  return ts.parseJsonConfigFileContent(config, ts.sys, ROOT, undefined, CONFIG);
};

const compile = (rootNames) => {
  const { options } = readConfig();
  const program = ts.createProgram({ rootNames, options });
  const result = program.emit();
  const diagnostics = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics];
  if (diagnostics.length > 0) {
    const host = { getCanonicalFileName: (name) => name, getCurrentDirectory: () => ROOT, getNewLine: () => "\n" };
    throw new Error(ts.formatDiagnostics(diagnostics, host));
  }
};

const filesUnder = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });

// Resolution stays `bundler` (several dependencies type their exports for it), which does not
// require the extension Node does. So the output is checked instead: every relative import in
// build/ must name a file that exists there, or plain Node would fail on it at startup.
const unresolvedImports = () =>
  filesUnder(OUT_DIR)
    .filter((file) => /\.(js|mjs)$/.test(file))
    .flatMap((file) =>
      ts
        .preProcessFile(readFileSync(file, "utf8"), true, true)
        .importedFiles.map((imported) => imported.fileName)
        .filter((specifier) => specifier.startsWith("./") || specifier.startsWith("../"))
        .filter((specifier) => !existsSync(path.resolve(path.dirname(file), specifier)))
        .map((specifier) => `${path.relative(ROOT, file)}: ${specifier}`),
    );

const copyBeside = (relative) => {
  const target = path.join(OUT_DIR, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(path.join(ROOT, relative), target);
};

const copyRuntimeFiles = (pluginNames) => {
  readdirSync(path.join(ROOT, "bin"))
    .filter((name) => BIN_RUNTIME.test(name))
    .forEach((name) => copyBeside(path.join("bin", name)));
  copyBeside(path.join("plugins", "plugins.json"));
  pluginNames.forEach((name) => PLUGIN_SHIMS.forEach((shim) => copyBeside(path.join("plugins", name, shim))));
};

const main = () => {
  const pluginNames = localPluginNames();
  if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true });
  compile([...readConfig().fileNames, ...pluginNames.flatMap(pluginEntries)]);
  copyRuntimeFiles(pluginNames);
  const unresolved = unresolvedImports();
  if (unresolved.length > 0) throw new Error(`imports with no file in build/:\n${unresolved.join("\n")}`);
  console.log(`build-server: compiled into ${path.relative(ROOT, OUT_DIR)}/`);
};

try {
  main();
} catch (error) {
  console.error(`build-server: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

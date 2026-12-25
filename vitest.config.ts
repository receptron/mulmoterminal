import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { runsDocsReadTrace } from "./test/support/docsTraceRun.ts";

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: "jsdom",
    globalSetup: ["./test/support/spec-homes.ts"],
    // Moves the home folder first, tears down every mounted component after each test, and removes
    // every temp directory the file asked for when it finishes — see each file for why.
    setupFiles: [
      "./test/support/setup-scratch-home.ts",
      "./test/setup-auto-unmount.ts",
      "./test/support/setup-temp-dirs.ts",
      "./test/setup-i18n.ts",
      "./test/setup-dom-layout.ts",
      "./test/setup-forget-last-known.ts",
      ...(runsDocsReadTrace(process.platform, process.env) ? ["./test/support/setup-docs-read-trace.ts"] : []),
    ],
    include: ["src/**/*.spec.ts", "test/**/*.spec.ts", "server/**/*.spec.ts", "bin/**/*.spec.ts"],
    // The suite runs files in parallel across all cores. On a machine also running a build
    // (a dev's `yarn build` alongside `yarn test`) the cores are oversubscribed, so an
    // I/O- or mount-heavy test that finishes in milliseconds when idle can cross vitest's
    // 5s default and flake — the victim is whichever test is running at peak load, not any
    // one test. CI never hits this (it doesn't build and test at once). A roomier baseline
    // absorbs the load spike without slowing the normal case (passing tests still finish in
    // ms) or masking a real hang (that still trips this ceiling).
    testTimeout: 15_000,
    // A spec importing the plugin registry must not load the plugins installed in the developer's
    // own workspace ledger (server/infra/tools/runtime-plugins.ts).
    env: { MULMOTERMINAL_SKIP_INSTALLED_PLUGINS: "1" },
  },
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";

// A spec that imports a module only after vi.resetModules pays for transforming its whole graph
// inside the first test to get there, against testTimeout: seconds when cold, and past 15s on a
// loaded runner. Called at module scope, this moves that cost into collection, which has no
// timeout; resetModules keeps the transforms, so each test then pays only for evaluation. HOME
// points at a scratch directory meanwhile, because evaluating a module can read the user's config.
export async function warmUnderScratchHome(load: () => Promise<unknown>): Promise<void> {
  const home = mkdtempSync(path.join(tmpdir(), "mt-warm-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  try {
    await load();
  } finally {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  }
}

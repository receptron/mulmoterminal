// The last-known stores (src/composables/lastKnown.ts) are module state: without this, one spec's
// answer for a directory would be shown at once by the next spec mounting the same directory.
import { afterEach } from "vitest";
import { forgetLastKnown } from "../src/composables/lastKnown";

afterEach(() => forgetLastKnown());

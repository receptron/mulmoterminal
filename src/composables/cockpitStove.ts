import { createGlobalFlag } from "./globalFlag";
import { COCKPIT_STOVE_DEFAULT } from "../../common/cockpitStove";

// Whether the cockpit roster has the stove above it (#4387), hydrated from /api/config. The default
// lives in common/cockpitStove.ts; the key stays literal here, for the reason
// common/showLoadAverage.ts gives.
const flag = createGlobalFlag("cockpitStove", COCKPIT_STOVE_DEFAULT);

export const cockpitStove = flag.state;
export const setCockpitStove = flag.set;
export const saveCockpitStove = flag.save;

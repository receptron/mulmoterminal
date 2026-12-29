import { createGlobalFlag } from "./globalFlag";
import { COCKPIT_IDLE_ONE_LINE_DEFAULT } from "../../common/cockpitIdleOneLine";

// Whether an idle cockpit-roster row is cut to one line (#4387), hydrated from /api/config. The
// default lives in common/cockpitIdleOneLine.ts; the key stays literal here, for the reason
// common/showLoadAverage.ts gives.
const flag = createGlobalFlag("cockpitIdleOneLine", COCKPIT_IDLE_ONE_LINE_DEFAULT);

export const cockpitIdleOneLine = flag.state;
export const setCockpitIdleOneLine = flag.set;
export const saveCockpitIdleOneLine = flag.save;

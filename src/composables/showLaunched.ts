// A terminal launched by hand while another screen is in front of the grid (#4320).
import { ref } from "vue";
import { screenInFront } from "./gridCover";
import { leavingLosesInput } from "./leavingScreen";
import { bringGridForward } from "./useNewTerminal";

const NOTICE_MS = 8000;

/** Which launch the note that a terminal opened behind the screen in front is about; null while it is not up. */
export const launchedBehind = ref<number | null>(null);
let launches = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function dropLaunchedBehind(): void {
  clearTimeout(timer);
  launchedBehind.value = null;
}

function noteLaunchedBehind(): void {
  dropLaunchedBehind();
  launches += 1;
  launchedBehind.value = launches;
  timer = setTimeout(dropLaunchedBehind, NOTICE_MS);
}

/** Brings the grid to the front for it. Not where that would lose what was entered in the screen in front: the launch is
 *  noted there instead. */
export function showLaunched(): void {
  if (!screenInFront.value) return;
  if (leavingLosesInput()) noteLaunchedBehind();
  else bringGridForward();
}

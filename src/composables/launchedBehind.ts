// The note that a terminal opened behind the screen in front, which stays for what was entered in it.
import { ref } from "vue";
import { leavingLosesInput } from "./leavingScreen";

const NOTICE_MS = 8000;

/** Which launch the note is about; null while it is not up. */
export const launchedBehind = ref<number | null>(null);
let launches = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function dropLaunchedBehind(): void {
  clearTimeout(timer);
  launchedBehind.value = null;
}

/** For a terminal just placed. Answers whether the screen in front stays for what was entered in it; if so, the note is up. */
export function staysForInput(): boolean {
  if (!leavingLosesInput()) return false;
  dropLaunchedBehind();
  launches += 1;
  launchedBehind.value = launches;
  timer = setTimeout(dropLaunchedBehind, NOTICE_MS);
  return true;
}

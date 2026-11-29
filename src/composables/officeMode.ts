// Office mode: the app opened as a chat with one agent, for someone who came for documents and
// spreadsheets rather than for terminals (plans/launch-mulmooffice.md).
//
// It is a way of SHOWING the grid, not a second app: the same cells, the same sessions, the same
// Canvas pane. What changes is that one workspace cell is enlarged, shown as a chat, and the
// supervising chrome around it (toolbar, roster, cell header) is left out.
//
// Entered through `/office` (which `mulmoterminal --office` opens) and remembered for the tab, so
// a reload stays in it. Per tab rather than per browser: a second tab opened on the plain address
// is the full MulmoTerminal, which is the way back for anyone who wants it.
import { ref } from "vue";

const KEY = "mt-office-mode";

function stored(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export const officeMode = ref(stored());

export function setOfficeMode(on: boolean): void {
  officeMode.value = on;
  try {
    if (on) sessionStorage.setItem(KEY, "1");
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage refused (private mode): the mode still holds until the page is reloaded.
  }
}

// Asks before the browser's back or forward button leaves a page whose half-filled form would go with it.
//
// Only for those. What navigates in the app itself changes other things first (a tab, a cell, an office chat), trusting that
// the page will change, so refusing it here would leave them changed.
import type { RouteLocationNormalized } from "vue-router";
import { i18n } from "../i18n";
import { router } from "../router";
import { halfFilledForm } from "./leavingScreen";

const byHistory = { moved: false };
router.options.history.listen(() => {
  byHistory.moved = true;
});

const entryNow = (): unknown => router.options.history.state.position;
const page = { entry: entryNow() };
router.afterEach((_to, _from, failure) => {
  if (!failure) page.entry = entryNow();
});

// The router goes back to the entry it left, but a second press already under way takes it past that one.
const SETTLED_MS = 300;
function returnToEntry(): void {
  const now = entryNow();
  if (typeof page.entry === "number" && typeof now === "number" && now !== page.entry) router.go(page.entry - now);
}

function staysForForm(): boolean {
  if (!halfFilledForm() || window.confirm(i18n.global.t("leavingScreen.loseForm"))) return false;
  setTimeout(returnToEntry, SETTLED_MS);
  return true;
}

const isSamePage = (to: RouteLocationNormalized, from: RouteLocationNormalized): boolean => to.path === from.path && to.query.project === from.query.project;
router.beforeEach((to, from) => {
  const { moved } = byHistory;
  byHistory.moved = false;
  return !moved || isSamePage(to, from) || !staysForForm();
});

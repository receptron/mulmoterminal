// Asks before a page is left whose half-filled form would go with it, by the browser's back button or any other way.
import { i18n } from "../i18n";
import { router } from "../router";
import { isGoingToGrid } from "./gridCover";
import { halfFilledForm } from "./leavingScreen";

// The terminal picked has the keyboard before the address changes, so it is too late to ask there.
router.beforeEach(() => isGoingToGrid() || !halfFilledForm() || window.confirm(i18n.global.t("leavingScreen.loseForm")));

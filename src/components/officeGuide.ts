// The examples a place of the office offers to start from: what there is to choose, and whether
// the reader has put them away. The wording is `officeGuide.<place>.<id>` (src/i18n/office).
import { ref } from "vue";

export type OfficeGuidePlace = "documents" | "collections";

export interface OfficeGuideStarter {
  id: string;
  /** A Material Symbols name. */
  icon: string;
}

export const OFFICE_GUIDE_STARTERS: Record<OfficeGuidePlace, readonly OfficeGuideStarter[]> = {
  documents: [
    { id: "minutes", icon: "groups" },
    { id: "report", icon: "description" },
    { id: "estimate", icon: "request_quote" },
    { id: "table", icon: "table_chart" },
    { id: "slides", icon: "slideshow" },
  ],
  collections: [
    { id: "customers", icon: "contacts" },
    { id: "tasks", icon: "checklist" },
    { id: "expenses", icon: "receipt_long" },
    { id: "inquiries", icon: "support_agent" },
  ],
};

// The places whose examples were put away, kept by this browser. Someone who knows what to ask for
// hides them once and is left with one small button; nothing else is remembered.
export const OFFICE_GUIDE_HIDDEN_KEY = "office_guide_hidden_v1";

const PLACES: readonly string[] = ["documents", "collections"];

function readHidden(): OfficeGuidePlace[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(OFFICE_GUIDE_HIDDEN_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((each: unknown): each is OfficeGuidePlace => typeof each === "string" && PLACES.includes(each)) : [];
  } catch {
    return [];
  }
}

const hidden = ref<OfficeGuidePlace[]>(readHidden());

export const officeGuideHidden = (place: OfficeGuidePlace): boolean => hidden.value.includes(place);

export function setOfficeGuideHidden(place: OfficeGuidePlace, put: boolean): void {
  hidden.value = put ? [...hidden.value.filter((each) => each !== place), place] : hidden.value.filter((each) => each !== place);
  try {
    localStorage.setItem(OFFICE_GUIDE_HIDDEN_KEY, JSON.stringify(hidden.value));
  } catch {
    // Storage that cannot be written: the choice lasts as long as the page.
  }
}

/** Test seam: read what the browser keeps again. Not used by the app. */
export function reloadOfficeGuide(): void {
  hidden.value = readHidden();
}

// Where the office starts, decided once for the life of the page (plans/feat-office-toolbar-switch.md).
let decided = false;

/** The user is somewhere in the office by their own choice, or the first look at what they have
 *  has been taken: from here the lists read at the start no longer decide the place on screen.
 *  Answers whether they still could. */
export function officeStartDecided(): boolean {
  const was = decided;
  decided = true;
  return was;
}

// Counted up each time the user picks a conversation themselves (a document tab), so a start decided
// from lists read before it does not replace what they picked.
let choices = 0;
export const officeChoices = (): number => choices;
export function noteOfficeChoice(): void {
  choices += 1;
}

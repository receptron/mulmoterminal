export const dirOrderEn = {
  intro:
    "The directories the launcher offers, in the order it shows them. Each one's rank is its orderPriority, grouped by the thousand. Up and down swap two rows inside a group; moving to another group puts a row at its end.",
  blockHeading: "{start} – {end}",
  unsetHeading: "No rank (after every ranked directory)",
  empty: "No directories yet — open a terminal somewhere and it will be listed here.",
  moveUp: "Move {name} up",
  moveDown: "Move {name} down",
  moveToBlock: "Group for {name}",
  addTo: "Add to…",
  addToNamed: "Add {name} to a group",
  failed: "Could not save the new order. The list shows what is on disk now.",
  readFailed: "Could not read {names}, so nothing can be moved yet.",
  retry: "Retry",
  note: "A rank is written to whichever file already holds it, or to .mulmoterminal.local.json when neither does.",
};

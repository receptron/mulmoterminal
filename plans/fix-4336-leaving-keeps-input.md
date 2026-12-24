# What is half typed is lost when Accounting or a collection is left (#4336)

## Problem

Accounting is made anew each time it is opened, so a book's name or an entry half typed is gone after a look at the terminals. A
collection's form lives inside the plugin's view, which goes with the page the address names, so the browser's back button closes
it without a word.

## Change

- **Accounting** is only hidden once something was entered in it. When nothing was, it is still made anew: its dates start from
  today, and a book list that failed to load is read again.
- **A collection's form**: the browser asks before the page changes, when a field in a form or dialog of that screen was written in
  and is still there. A form saved or cancelled is gone, so nothing is asked. The search is in no form and does not count.
- `askBeforeLeaving.ts` is the app's first navigation guard that can refuse. `afterEach` also runs for a navigation that was
  refused, so what records the screen in front (tabs, last place, office mode) goes through `afterArriving`, which leaves those out.

Keeping the collection view hidden too was not chosen: it reads its page and project from the address, and a Collections pane
beside a terminal would take them over while it is hidden.

## Left out

- Going to a terminal picked in the grid (the palette): it has the keyboard before the address changes. It leaves as before.
- What is typed in a view of a collection's own (an embedded page), which cannot be seen from outside.
- Reloading or closing the tab.
- Escape in a collection's form, which cancels the form and also closes the screen.

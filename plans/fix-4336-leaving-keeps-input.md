# What is half typed is lost when Accounting or a collection is left (#4336)

## Problem

Accounting is made anew each time it is opened, so a book's name or an entry half typed is gone after a look at the terminals. A
collection's form lives inside the plugin's view, which goes with the page the address names, so the browser's back button closes
it without a word.

## Change

- **Accounting** is only hidden once something was entered in it. When nothing was, it is still made anew: its dates start from
  today, and a book list that failed to load is read again.
- **A collection's form**: the browser's back and forward buttons ask first, when something was entered in a form of that screen
  that is still open, or a question for a chat is written and not sent.
- Only those two buttons ask. What navigates in the app changes other things first (a tab, a cell, an office chat), trusting that
  the page will change, so a refusal there would leave them changed. The form covers the toolbar anyway.
- `afterEach` also runs for a navigation that did not take place, so what records the screen in front (tabs, last place, office
  mode) goes through `afterArriving`, which leaves those out.
- A second press of the button already under way takes the router past the entry it goes back to. The address is then put right,
  a moment later. Nothing in the app waits for that: a wait would let another press cancel what navigates in the app.
- The view of a collection is made anew for each collection. The plugin keeps an open form when only its collection changes, and
  saving would write it into the next one.

Keeping the collection view hidden too was not chosen: it reads its page and project from the address, and a Collections pane
beside a terminal would take them over while it is hidden.

## Left out

- Going elsewhere in the app with a form open, for example from the palette: it leaves as before.
- A row only added or taken out with its button, and a feed's address being typed.
- What is typed in a view of a collection's own (an embedded page), which cannot be seen from outside.
- A form that a reload of its collection takes down and puts back with what was typed: it does not ask until something more is
  typed. The plugin would have to put off the reload while a form is open, as it does for live updates.
- Reloading or closing the tab.
- Opening another screen in the moment before the address is put right: that entry of the history is then
  replaced, and closing the other screen can go to the terminals instead of the office.
- A journal entry half typed is dropped by Accounting when its book is changed elsewhere, shown or hidden. That is the plugin's.
- Escape in a collection's form also closes the screen: #4338.

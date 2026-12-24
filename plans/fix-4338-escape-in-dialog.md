# Escape in a dialog over a full-screen view closes the view as well (#4338)

## Problem

`useEscapeToClose` listens on the window. A dialog over the view that answers Escape itself closes, and the same key press then
closes the view: a collection's form is cancelled and the whole Collections screen goes.

## Change

The view stays when the key was pressed inside a dialog (`role="dialog"`), by the event's path. That also goes through a plugin's
shadow root, and still names a dialog the key has just taken away. The dialog for a feed's address has no role, so its field is
named. Escape that takes back an input method's conversion does not close the view either.

## Left out

- Two dialogs of the plugins that do not answer Escape themselves: a new book in Accounting, and the buttons beside a feed's
  address. Escape there still closes the view. Holding it back would leave the key doing nothing; the plugins have to answer it.
- A dialog that is open without having the keyboard: Escape closes the view, as before.

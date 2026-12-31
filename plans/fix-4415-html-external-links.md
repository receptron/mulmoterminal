# fix: an external link in a presentHtml page opens in a new tab (#4415)

## Problem
The card's iframe and the response CSP are both `sandbox allow-scripts`. Without `allow-popups` a
`target="_blank"` link opens nothing, and a link without a target loads the site inside the frame,
where a site that refuses framing replaces the page with an error.

## Measured before designing (real Chrome)
- A click in the sandboxed frame that posts to the parent lets the parent's `window.open` through with
  the popup blocker on, and `navigator.userActivation.isActive` is true there. A message posted by the
  page with no click finds it false.
- `allow-popups` in the attribute and the CSP opens `target="_blank"` links, but not links without a
  target, and lets the page open tabs with no click when the popup blocker is off.

## Fix
- `common/htmlLinkMessage.ts`: the script that posts a clicked link written with `http://` or
  `https://`, and the reader that
  accepts only an http(s) URL. The script takes a click only after the card has answered its `hello`,
  so under a card from an older version a link keeps the browser's default; and the link is a
  `_blank` one as the click leaves the page's handlers, which this frame cannot open, so the script
  decides, and reads the destination, after all of them are done, wherever they stop the click.
- A click with a modifier key is left alone: measured in Chrome, the browser opens that one itself from
  the sandboxed frame, and handing it over as well opened two tabs with the popup blocker off.
- `server/backends/plugins/html.ts`: the two presentHtml mounts append the script after the page's
  bytes, which are streamed unchanged.
- `src/components/presentHtmlView.ts`: the card listens to its own frame and opens the link when the
  user has just acted. The browser says that they did, not what they acted on.

## Left out
- The Files pane's HTML preview, which takes no message from an HTML page on purpose (#2269).
- A page opened in a tab of its own, where `target="_blank"` is still blocked by the CSP: there is no
  host to ask, so that is a decision about the CSP.

## Spec
- The script, run in jsdom: which clicks it posts and which it leaves alone.
- The reader: http(s) accepted, everything else refused.
- The card: its own frame with a gesture opens; no gesture, another window or another scheme does not.
- The routes: the page's bytes, then the script; the Files pane's routes, the page's bytes alone.
- The registered presentHtml card, mounted in its Shadow DOM, answers and opens.

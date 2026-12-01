# feat: the keyframe timeline in animateVector (part 2 of #3715)

## Goal

The second of #3715's three parts: the user edits the animation's timing on the card, and the agent
continues from what they did.

## Shape

| File | Role |
|---|---|
| `keyframeEditing.ts` (new, pure) | move a keyframe in time, add one at the play head from the object's values then, delete one, change its easing; every result read again through `readAnimation` |
| `Timeline.vue` (new) | a row per animated object with its keyframes as marks on a time axis; drag a mark in time (or arrow keys); a play head the user drags to scrub; select a keyframe |
| `KeyframeControls.vue` (new) | for the selected keyframe: its time, its easing, delete; **Add keyframe** for the object at the play head |
| `animationData.ts` | the animation the card shows (the user's from `viewState`, else the agent's) and the hand-back text |
| `View.vue` | the timeline under the picture; edits kept in `viewState`; **Send this to the agent**, **Back to the agent's version** |
| i18n, docs | five locales; features en / ja |

## Decisions

- **A keyframe keeps its values when it moves in time**; dropped onto another keyframe's time, it replaces
  that one (one keyframe per time, as the document already says).
- **Add keyframe takes every animated property's value at the play head**, so adding one never changes the
  motion until it is moved or edited; for an object with no track yet it takes the object's own x, y,
  rotation, scale and opacity, which starts its track.
- **Times snap to a hundredth of a second**, so a drag does not leave 1.2345678 in the document.
- **Every edit is read again through `readAnimation`**, so the card holds only what the agent's call could.

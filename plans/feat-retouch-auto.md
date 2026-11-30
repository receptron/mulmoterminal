# feat: Auto in retouchPhoto (part of #3640)

## Goal

"Auto" the way an AI-native editor should do it: the agent proposes a full set of values for the
photo and says why, in the card's note. This is the last item #3640 lists.

## Shape

| File | Change |
|---|---|
| `photoStats.ts` (new, pure) | brightness (mean, 1st and 99th percentiles), crushed and blown shares, warm/cool and green/magenta cast, mean saturation, measured on an RGBA frame |
| `retouchData.ts` | `autoRequestText`: the request and the measurements |
| `View.vue`, `i18n/` | an Auto button (disabled until the photo has loaded) that sends the request through `sendTextMessage` |
| `toolDefinition.ts` | one prompt sentence: when asked to auto-adjust, decide every value yourself and say why in note |

## Decisions

- **The card measures, the agent decides.** The numbers a histogram gives are exact and cheap in the
  browser; judging what the photo should look like is the agent's, from the photo itself. Sending both
  in one request keeps the decision with the agent and gives it facts it cannot read off an image
  reliably (how much is clipped, how strong a cast is).
- **Measured on the untouched photo** (the preview before any adjustment), and the request asks for
  values from neutral, so Auto does not compound on the current settings.
- **No new tool or argument**: Auto is a request to the agent, answered with the same `retouchPhoto`
  call as any other, so the card, history and hand-back work unchanged.

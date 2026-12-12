# refactor: the editVideo card's output sections share their setup (#3964, part 2 of 3)

## Problem

jscpd flags `PublishText.vue` against `Thumbnail.vue` (code scanning alert #286). Both:

- declare the same four props;
- start `useOutputJob` the same way;
- decide whether the button is offered with the same expression: a finished render, captions
  done, and not stale.

That expression has a third copy in `CaptionWords.vue`, under other prop names.

## Change

- `captionedRender.ts`: `isCaptionedRender(render, stale)`. This is the rule, pure, used by all
  three components.
- `useRenderOutput.ts`:
  - `RenderOutputProps`: the four props;
  - `useRenderOutput(client, props)`: `useOutputJob` plus `canStart`.
- `PublishText.vue` and `Thumbnail.vue` declare `defineProps<RenderOutputProps>()` and take
  `canStart` under their own names (`canWrite`, `canMake`).

## Behaviour preservation

The old copies of the three components were mounted beside the new ones. The output-job client and
the caption read were mocked, and the rendered HTML and the server calls were compared at three
points:

- after mount;
- after pressing the first button, when there was one;
- after changing `render` and the stale flag on a mounted component.

The generated inputs were:

- every render state, including each captions outcome;
- both staleness values;
- every job state, including a finished job of other clips.

There were no differences. Checks on the harness itself:

- Dropping the staleness test from the rule, or widening the captions test, produced differences.
- Making `useRenderOutput` destructure `props` (losing reactivity) produced differences in the
  output sections. It produced none in `CaptionWords`, which does not use the composable.

Kept from the harness:

- `test/plugins/editVideo/captionedRender.spec.ts`: the rule in both directions, over every render
  and captions state.
- `test/plugins/editVideo/useRenderOutput.spec.ts`: `canStart` follows prop changes on a mounted
  component, and the job is asked about the video given.

Both are break-verified with the same two mutations.

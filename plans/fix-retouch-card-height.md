# fix: keep the photo in view on the retouchPhoto card (#3712)

## Goal

The card is far taller than the Canvas pane, so the photo scrolls out of view while a slider below it is
moved. Keep the photo in view, and start the card short.

## Shape

| File | Change |
|---|---|
| `src/components/PluginFrame.vue` | the card's mount clips with `overflow: clip` instead of `hidden`: the same rounded clip, without making the mount a scroll container, which stopped `position: sticky` inside any card |
| `plugins/retouchPhoto/View.vue` | the preview sticks to the top of the pane (a little shorter, so the controls keep room); Light, Colour, Detail, Effects and Orientation fold under their headings, Light and Colour open at first |

## Decisions

- **Sticky, not a side-by-side layout**: the pane is narrow, and the photo above the controls is what the card already is.
- **Folding with `<details>`**: native, keyboard-reachable, and a folded group's sliders keep their values; nothing is stored about which groups are open.
- **`overflow: clip` for every card**: it differs from `hidden` only in not being a scroll container (no programmatic scrolling of the mount, no sticky boundary), which no card relies on: each card's mount grows to its content unless the plugin sets a height, in which case the card scrolls its own inner element.

// The surface a plugin view is mounted on inside PluginFrame's shadow root.
//
// A plugin authored for MulmoClaude's light card draws dark text on white, so it gets that card
// whatever the theme. One that follows `data-appearance` draws its own background, but its body
// text inherits: nothing above the frame is guaranteed to set a colour, and without one the
// browser's black reaches into the shadow root and lands on the dark pane.
export interface PluginSurface {
  background: string | null;
  color: string;
}

export const LIGHT_CARD_SURFACE: PluginSurface = { background: "#ffffff", color: "#111827" };
export const THEMED_SURFACE: PluginSurface = { background: null, color: "var(--text)" };

export const pluginSurface = (followsAppearance: boolean | undefined): PluginSurface => (followsAppearance === true ? THEMED_SURFACE : LIGHT_CARD_SURFACE);

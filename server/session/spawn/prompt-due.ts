/** An implementer's first prompt is not typed any later than this after the start that its record tells of. */
export const PROMPT_TYPED_WITHIN_MS = 240_000;

/** From then on the user is asked to give it. Later than the last moment it can still be typed, or the implementer would get it twice. */
export const PROMPT_DUE_MS = PROMPT_TYPED_WITHIN_MS + 60_000;

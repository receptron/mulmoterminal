import { computed, ref, type Ref } from "vue";
import { isTypingTarget } from "../editorKit/historyKeys.js";
import { markedRange, type MarkedRange } from "./marks.js";
import { nextShuttleRate, rewoundTime } from "./shuttle.js";
import { transportActionOf, type FrameDirection, type ShuttleDirection, type TransportAction } from "./transportKeys.js";

// The card's transport keys: Space, J / K / L, one frame, and the in / out marks. The player is the card's; this
// holds the shuttle's rate, plays backward (which the browser's player cannot) and keeps the marks.

export interface TransportPlayer {
  outputTime: Ref<number>;
  isPlaying: () => boolean;
  /** Plays forward from the play head, at the clip's speed times `forwardRate`. */
  play: () => Promise<void>;
  /** `forwardRate` changed while playing forward. */
  applyRate: () => void;
  /** Stops, whichever way it was going. The card's pause, which calls `reset` here. */
  pause: () => void;
  jumpTo: (outputTime: number) => void;
  cut: (range: MarkedRange) => void;
}

/** The page cannot read the video's frame rate, so a frame is a common one's. */
export const FRAME_S = 1 / 30;
const MS_PER_S = 1000;

// What takes Space or the arrows itself. The card (tabindex -1) is left out: it is where the keys land otherwise.
const CONTROLS = 'button, input, select, textarea, a[href], [role="slider"], [tabindex]:not([tabindex="-1"])';
const isControl = (target: EventTarget | null): boolean => target instanceof Element && target.closest(CONTROLS) !== null;

/** J / K / L: the forward rate the card plays at, and playing backward, which the browser's player cannot. */
function useShuttle(player: TransportPlayer) {
  const forwardRate = ref(1);
  const backwardRate = ref(0);
  const backward = computed(() => backwardRate.value > 0);
  let frameRequest: number | null = null;
  let lastFrame_ms: number | null = null;

  function signedRate(): number {
    if (backward.value) return -backwardRate.value;
    return player.isPlaying() ? forwardRate.value : 0;
  }

  /** Back to stopped at normal speed. The card's pause calls this, so anything that stops the player stops this too. */
  function reset() {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    lastFrame_ms = null;
    backwardRate.value = 0;
    forwardRate.value = 1;
  }

  function backwardFrame(now_ms: number) {
    const elapsed_s = lastFrame_ms === null ? 0 : (now_ms - lastFrame_ms) / MS_PER_S;
    lastFrame_ms = now_ms;
    const time = rewoundTime(player.outputTime.value, backwardRate.value, elapsed_s);
    player.jumpTo(time);
    if (time <= 0) player.pause();
    else frameRequest = requestAnimationFrame(backwardFrame);
  }

  async function shuttle(direction: ShuttleDirection) {
    const next = nextShuttleRate(signedRate(), direction);
    if (backward.value || next <= 0) player.pause();
    if (next > 0) {
      forwardRate.value = next;
      if (player.isPlaying()) player.applyRate();
      else await player.play();
    } else if (next < 0) {
      backwardRate.value = -next;
      frameRequest = requestAnimationFrame(backwardFrame);
    }
  }

  async function toggle() {
    if (player.isPlaying() || backward.value) return player.pause();
    await player.play();
  }

  return { forwardRate, backward, reset, shuttle, toggle };
}

/** The in and out marks, and the range between them cut. */
function useMarks(player: TransportPlayer) {
  const markIn = ref<number | null>(null);
  const markOut = ref<number | null>(null);
  const marked = computed(() => markedRange(markIn.value, markOut.value));

  /** The marks are times in the edit as it was: once its clips change they point somewhere else, so they go. */
  function clearMarks() {
    markIn.value = null;
    markOut.value = null;
  }

  /** The marked range cut, and the marks cleared; false when there is no range to cut. */
  function cutMarked(): boolean {
    const range = marked.value;
    if (!range) return false;
    player.cut(range);
    clearMarks();
    return true;
  }

  return { markIn, markOut, marked, cutMarked, clearMarks };
}

export function useTransport(player: TransportPlayer) {
  const shuttle = useShuttle(player);
  const marks = useMarks(player);

  function frame(direction: FrameDirection) {
    player.pause();
    player.jumpTo(player.outputTime.value + direction * FRAME_S);
  }

  /** Whether the action did something, so the key's own effect (scrolling, going back) is held back. */
  async function perform(action: TransportAction): Promise<boolean> {
    if (action.kind === "toggle") await shuttle.toggle();
    else if (action.kind === "shuttle") await shuttle.shuttle(action.direction);
    else if (action.kind === "frame") frame(action.direction);
    else if (action.kind === "markIn") marks.markIn.value = player.outputTime.value;
    else if (action.kind === "markOut") marks.markOut.value = player.outputTime.value;
    else return marks.cutMarked();
    return true;
  }

  function onKey(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    const { key, metaKey, ctrlKey, altKey } = event;
    const action = transportActionOf({ key, metaKey, ctrlKey, altKey, inField: isTypingTarget(event.target), onControl: isControl(event.target) });
    if (!action) return;
    // Decided before the await: a key's default cannot be held back once the handler has yielded.
    if (action.kind !== "cutMarked" || marks.marked.value) event.preventDefault();
    void perform(action);
  }

  return {
    forwardRate: shuttle.forwardRate,
    backward: shuttle.backward,
    reset: shuttle.reset,
    markIn: marks.markIn,
    markOut: marks.markOut,
    marked: marks.marked,
    clearMarks: marks.clearMarks,
    onKey,
    perform,
  };
}

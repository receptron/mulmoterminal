// Whether a session's agent is still at what it shows on startup, as far as the host can say.
//
// The chat keeps a window onto the terminal open over a session nothing has been said in, because a
// login or the trust dialog would otherwise sit hidden (chatStarting.ts). An agent that is past
// those posts a hook, the host remembers that it did, and the window can close without waiting for
// the first message.
//
// The host says so in the answer to the lookup the chat already makes on coming up
// (openQuestion.ts), so nothing is asked here unless that answer was "not yet". A host that does
// not say at all (an older one) is not asked again: the window then stays open until the first
// turn, as it did before the host could say, and an idle session is not polled.
import { computed, onBeforeUnmount, watch, type ComputedRef, type Ref } from "vue";
import { CHAT_SURFACE } from "../../common/askQuestion";
import { lookUpOpenQuestion, startedBySession } from "./openQuestion";

const ASK_EVERY_MS = 1500;

/** `noTurnYet`, until the host has said `sessionId`'s agent started. */
export function useStillStarting(sessionId: () => string | null, noTurnYet: Ref<boolean>): ComputedRef<boolean> {
  let timer: ReturnType<typeof setInterval> | null = null;
  const said = computed(() => {
    const id = sessionId();
    return id ? startedBySession.get(id) : undefined;
  });

  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function ask(): void {
    const id = sessionId();
    if (id) void lookUpOpenQuestion(id, CHAT_SURFACE);
  }

  watch(
    () => noTurnYet.value && said.value === false,
    (asking) => {
      stop();
      if (asking) timer = setInterval(ask, ASK_EVERY_MS);
    },
    { immediate: true },
  );
  onBeforeUnmount(stop);
  return computed(() => noTurnYet.value && said.value !== true);
}

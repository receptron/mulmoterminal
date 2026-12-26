import { GivenUpError, InputBlockedError, type SendOptions } from "../../server/backends/remoteHost/terminalInput.js";

/** Sends as the real one does: only when nothing holds the session, and the line is still wanted. `typed` hears of each that is. */
export const askingSend =
  (typed: (session: string) => void) =>
  async (session: string, _text: string, options: SendOptions): Promise<void> => {
    if (await options.blocked?.()) throw new InputBlockedError();
    if (options.isGivenUp?.()) throw new GivenUpError(session);
    typed(session);
  };

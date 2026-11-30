// Whether a cell was left showing its session as a chat.
//
// Remembered under the cell's number, as the SESSION it was turned on for. The number alone is not
// enough: a closed cell's number is given to the next one opened, and a reload numbers the cells
// again, so a preference stored as a bare flag was inherited by a session it was never set for,
// and a new terminal opened as a chat.
import { readStored, writeStored } from "../utils/localStore";

export const chatModeKey = (uid: number): string => `mt-cell-chat-${uid}`;

/** The cell numbered `uid` was left as a chat, and it still holds the session that was for. */
export const chatRemembered = (uid: number, sessionId: string | null): boolean => sessionId !== null && readStored(chatModeKey(uid)) === sessionId;

/** Remember the cell as a chat of `sessionId`, or as a terminal when null. */
export const rememberChat = (uid: number, sessionId: string | null): void => writeStored(chatModeKey(uid), sessionId ?? "");

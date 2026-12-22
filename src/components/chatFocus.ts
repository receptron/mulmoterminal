// Whether the chat's message box takes the keyboard when the view comes up.
//
// The view mounts for reasons the user did not choose: un-zooming brings every tiled chat cell
// back at once, a reload restores them all, and a cell's chat appears by itself once its session
// is known. Each of those taking the focus leaves it in whichever cell happened to mount last, so
// the next key goes somewhere nobody picked. Only the cell being looked at, or a chat the user has
// just switched on, is a place the keyboard was asked for.

export interface ChatMountCause {
  /** The cell is the enlarged one, and not because the server closed the one before it. */
  expanded: boolean;
  /** This mount is the user's own toggle turning the chat on. */
  toggledByUser: boolean;
}

export const focusChatOnMount = (cause: ChatMountCause): boolean => cause.expanded || cause.toggledByUser;

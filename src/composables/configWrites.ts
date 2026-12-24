let taken = 0;

/** How many changes to the config the server has taken from this page. A config read during which it
 *  moved may lack one of them, and is made again rather than adopted. Saved directories are not counted:
 *  they have their own version, which starting a terminal moves. */
export const configWritesTaken = (): number => taken;

export const noteConfigWriteTaken = (): void => {
  taken += 1;
};

export interface Asked {
  repo: string;
  since: number;
  until: number;
  /** The period ends now. */
  isLive: boolean;
  max: number;
  /** Logins to take as bots though GitHub calls them users. */
  bots: string[];
  conversations: boolean;
}
export function askedFor(argv: string[], now: number): Asked;

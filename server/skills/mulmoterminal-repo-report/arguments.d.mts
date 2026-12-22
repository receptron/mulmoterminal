export interface Asked {
  repo: string;
  since: number;
  until: number;
  /** The period ends now. */
  isLive: boolean;
  max: number;
  conversations: boolean;
}
export function askedFor(argv: string[], now: number): Asked;

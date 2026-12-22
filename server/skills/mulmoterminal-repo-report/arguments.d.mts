export interface Asked {
  repo: string;
  since: number;
  until: number;
  max: number;
  conversations: boolean;
}
export function askedFor(argv: string[], now: number): Asked;

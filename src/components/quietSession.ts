// Whether to mark a session as gone quiet (#4387).
import type { AttentionStatus } from "./attentionStatus";

export interface QuietFacts {
  status: AttentionStatus;
  /** False for a program the user started: it reads as working while open, and never reports. */
  isAgent: boolean;
  /** The server has heard nothing from the session for a while. */
  isSilent: boolean;
}

export const hasGoneQuiet = ({ status, isAgent, isSilent }: QuietFacts): boolean => status === "working" && isAgent && isSilent;

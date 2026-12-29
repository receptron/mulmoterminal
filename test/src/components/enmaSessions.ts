import { showsEnma } from "../../../src/components/burner";

const drawn = (sessionId: string) => showsEnma({ level: "burn", agents: 5, sessionId }, "random");
const candidates = Array.from({ length: 100 }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`);
const first = (wanted: boolean): string => {
  const id = candidates.find((candidate) => drawn(candidate) === wanted);
  if (id === undefined) throw new Error(`no session ${wanted ? "with" : "without"} Enma among the candidates`);
  return id;
};

/** A session whose strong flame has Enma in it, and one whose strong flame does not. */
export const ENMA_SESSION = first(true);
export const PLAIN_SESSION = first(false);
export const ENMA_FACE = '[data-testid="burner-enma"]';

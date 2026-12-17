// The ukiyo-e on the bathhouse wall, one per session: picked from a seed, so it stays put while the
// stage is redrawn at every heat level.
export const SENTO_MURALS = ["greatWave", "redFuji", "thunderFuji", "barrelFuji", "eveningShower"] as const;
export type SentoMural = (typeof SENTO_MURALS)[number];

/** The mural for a seed. Anything that is not a non-negative safe integer gets the first one. */
export function sentoMuralFor(seed: number): SentoMural {
  if (!Number.isSafeInteger(seed) || seed < 0) return SENTO_MURALS[0];
  return SENTO_MURALS[seed % SENTO_MURALS.length] ?? SENTO_MURALS[0];
}

# feat: sentō heat picture (#4117)

A tenth `playfulEffects` picture: a bathhouse tub under a painted wall. The water ripples, steams,
bubbles and comes to a rolling boil as the load climbs; the finale boils over in a splash and a
cloud of steam.

The wall carries one of five ukiyo-e murals (`sentoMural.ts`): Hokusai's wave, red Fuji, Fuji under
lightning, Fuji through a cooper's barrel, and Hiroshige's sudden shower on a bridge.

- **The mural is per session, not per mount.** The overlay remounts the stage at every level, so a
  `Math.random` at mount would repaint the wall each time the load moved. `HeatStage` takes an
  optional `seed` and provides it (`HEAT_SEED`); `CpuHeatOverlay` hands it a hash of the session.
- **Injected, not a fourth prop.** Every picture keeps the three-prop contract that
  `heatFigureProps.spec.ts` pins; only a picture with variants reads the seed.
- **A second hash.** The seed is `hashOf(sessionId + "#variant")`, not the hash `"random"` picks the
  picture with, so the mural does not follow from the picture index.
- `"sento"` joins `HEAT_PATTERNS`; as with `"ufo"`, `"random"` picks by hash modulo the list
  length, so adding one reassigns some sessions' pictures.
- The finale ends inside `FINALE_SHOW_MS`.

# feat: steam locomotive heat picture (#4118)

An eleventh `playfulEffects` picture: a steam locomotive. It stands puffing at the first level, its
wheels and crank rod turn from the second (the sleepers slide by, so it looks under way), the smoke
comes faster and thicker, sparks fly from the stack at the top, and on the finale it blows its
whistle (two short blasts and a long one) and steams off the right edge.

- `"train"` joins `HEAT_PATTERNS`; `"random"` picks by hash modulo the list length, so adding one
  reassigns some sessions' pictures.
- No text in the picture: the whistle is drawn as steam, so nothing needs translating.
- The finale (0.6s of whistle, then 1.4s of departure) ends inside `FINALE_SHOW_MS`.
- Reduced motion keeps the wheels, sleepers and smoke still, as the other pictures do.

# Enma in some of the strong flames (#4387)

Asked for while items 5 to 7 were being built: besides the flames, Enma, the king of hell, should turn up at random.

- **Where**: in the burner, on the strong flame only. He takes the middle flame's place; the red flames beside him, their
  motion, the agent count and the words stay, so the level reads as before. Every view that draws the burner gets him.
- **Random by session**: drawn from a hash of the session's id, as the pictures behind a terminal are. All views of one
  session agree, and he does not come and go with each re-render. A session keeps its face for its whole life.
- **`playfulEffects: "off"` removes him** and leaves the flame. No setting of his own: he is one more playful picture.
- **Not said in words**: he means nothing the strong flame does not. The guides do not mention him, as they do not say
  when the other pictures appear.
- `showsEnma` in `src/components/burner.ts` decides, `BurnerEnma.vue` draws. A burner carries its session's id for this.

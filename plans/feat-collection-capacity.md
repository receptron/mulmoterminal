# feat: `capacity` — MulmoTerminal's half

Tracking: receptron/sharedapp#82. Readers went first: MulmoServer (rules + public page, deployed)
and `@receptron/sharedapp` (the `collections.*.capacity` declaration, `appCountersPath`,
`initialCounters`). This is the host that publishes, and that writes records as the owner, the
staff and a participant's agent.

## The contract the rules hold every writer to

- `apps/{aid}/counters/{cid}` = `{ count, last }`. A create in a collection declaring `capacity`
  must step it `+1` in the same commit, naming the new row. No counter: every create is refused.
- Up only. A delete gives no seat back; only the owner resets the counter.

## What changes here

1. **Publish creates each counter, only if absent** (`docs.create` returns false when it exists,
   and that is success). A republish that reset it would hand every seat out again. Written
   before the app document on a republish. On a first publish `claimApp` writes the app document
   first (a counter's create rule reads the roster out of it), so until the counters land the
   collection takes nothing. That gap is left closed on purpose: claiming without the ceiling
   would accept uncounted rows meanwhile, and for good if the run stopped there.
2. **Unpublish leaves the counters.** It closes the app to strangers while the roster goes on
   writing; a counter deleted there is recreated at zero by the next publish.
3. **`config/public` `form[cid].capacity`**, so the public page sends the counted write.
4. **Every create path this host has steps the counter**, through one transaction
   (`countedCreate.ts`): read the counter, refuse `full` when no seat is left, write the row (and
   its mirror), step the counter.
   - `commitPlannedWrite`: a participant's agent (`participate/submit.ts`).
   - The roster's own store (`sharedCollections.ts`): core's `FirestoreDocs.create` is wrapped,
     because core does not know about counters and the store creates through it.
5. **The author's preview does not write into a counted collection** (pane and headless alike). The
   row would take a real seat, and the undo or the headless clean-up deletes the row without giving
   the seat back. The counted write itself is proved by MulmoServer's rules tests.
6. The capacity comes from the RULES' source, `apps/{aid}.collections[cid].capacity`, read off the
   live app document — not from the working tree, which may not be what is deployed. A participant
   who cannot read the app document falls back to the published form's copy. A roster writer who
   cannot read it (a role scoped to one collection) asks the world-readable counter: none means a
   plain create; one means the counted write with the ceiling left to the rules, and a plain create
   if that is refused (a counter can outlive a `capacity` taken out of the declaration).
7. The words that said "the rules cannot count" now say it of standing rows, and name `capacity`
   as the one ceiling that is enforced: the agent tool, the skill, and the user guide.

## Decided

- A malformed `capacity` on the app document is refused before anything is written: the rules
  would refuse every create, and saying why is the host's job.
- An agent's successful submit into a counted collection is reported as holding a seat; `full` is
  its own refusal, never a retry.

# test: a re-read grant's new token and version, and ?v= on the granted route (#4078 item 4)

Test-only. Two gaps left from #4037's review:

- `test/src/composables/outsideGrant.spec.ts`: a re-read that receives a NEW grant URL and a new disk
  version draws from that URL with the new `?v=` — for a video (`mediaSrc`) and for a page too large
  to edit (`previewOnlySrc`).
- `test/server/backends/files/fileGrants.spec.ts`: the granted route answers a Range read and an
  HTML page the same with `?v=` on the URL as without it.

Break-verified: caching the grant per path turns both client tests red; refusing a query on the
granted route (Range path, and the page path alone) turns the server test red.

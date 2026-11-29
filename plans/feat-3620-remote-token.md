# feat: a per-remote token on a port of its own (#3620, part of #3506)

## Why

A remote MulmoTerminal trusts whatever reaches it from loopback: a request with no Origin from a
loopback peer, and a page on any `localhost` port (`server/infra/http/allowed-origin.ts`). The local
end of an `ssh -L` on the Mac is therefore open to every other page and program on the Mac, which can
drive the remote's terminals without the Mac's MulmoTerminal in between.

## Why a second port, not a token on the usual one

The remote's own programs reach its server over the same loopback address: every agent's hooks
(`/api/hook`, written into hook files users keep), the GUI MCP bridges, and the bundled skills' `curl`.
They are indistinguishable from the tunnel by address, so a token on the usual port would stop the
remote's own dots, sounds and tools. Handing them the token instead means rewriting every one of those
writers and every user's files, and a missed one fails silently.

So the token lives on a port of its own, and the `ssh -L` points at it. The usual port is unchanged.

## Decisions

- **Optional.** The remote opens the token port only when both are set: `gatewayPort` in its
  `config.json`, and the token in `~/.mulmoterminal/remote-token`. One without the other is a warning
  at startup and no port.
- **Every request on the token port needs the token**: HTTP (API and the page's files alike), the
  terminal WebSockets, and `/ws/pubsub`. A browser opening the remote directly through the tunnel is
  refused too; a remote with a token is reached through the Mac's MulmoTerminal only.
- **The token port is a gate in front of the usual port, not a second copy of the app.** It compares
  the token, removes the header, and replays the request or the upgrade to `<the address it is bound to>:<PORT>`, dropping the
  connection's own (hop-by-hop) headers on ordinary requests. Nothing
  behind it changes, and a route or an upgrade handler added later is behind the gate by construction.
- **Only for a server bound to loopback.** One bound beyond it is already reachable without the
  token, so a gate in front of it would protect nothing; the token port refuses to open. Replaying
  to the address the server is bound to, not to a fixed `127.0.0.1`, means a different process on
  `127.0.0.1:<PORT>` can never be what the gate hands the request to.
- **Where the secrets live.**
  - Remote: `~/.mulmoterminal/remote-token`, mode 600, written by `mulmoterminal remote-token`, which
    also narrows an existing file it shows. Not
    in `config.json`, whose values `GET /api/config` returns.
  - Mac: `token` on the `remoteHosts` entry. `remoteHosts` is read raw and never returned to the
    browser; a rejection reason never quotes it.
  - `gatewayPort` is not a secret, so it is in `config.json`, read raw like `remoteHosts`, so
    `POST /api/config` cannot set it.
- **Header** `x-mulmoterminal-token`, compared in constant time. Not `Authorization`, which the
  collection view token already uses.
- **The Mac sends it on every connection to that host**: the JSON forward, the byte proxy, the probe
  and reads, the WebSocket forward, and the socket.io relay. A header of the same name from the
  browser is dropped before forwarding.
- **A refused token is a state of its own** in `GET /api/remote-hosts` (`token-refused`), so the
  launch panel says the token is wrong rather than that the host is down.

## Out of scope

- Other users on the remote machine reaching its usual port: unchanged, as for any MulmoTerminal.
- TLS, and non-loopback remotes.
- The guide: the remote-hosts gateway itself has no guide page yet.

## One PR

The two halves are right or wrong together (one header, one contract), and neither can be seen
working without the other, so they ship as one: the token port and `mulmoterminal remote-token` on
the remote side; `token` on `remoteHosts`, the header on all five connections and the
`token-refused` state on the Mac side.

## Tests

- The token comparison and the startup plan, pure, in both directions (missing, short, malformed,
  equal length but different, the port equal to `PORT`, out of range).
- The token port against a real loopback server: a request, a body, a WebSocket upgrade and a
  socket.io handshake each pass with the token and are refused without it or with a wrong one, and
  the header never reaches the server behind it.
- The Mac side: each of the five connections carries the header when the host has a token and none
  when it has not, and a browser-supplied header never passes.

## Verification on the real stack

A scratch remote with a token port and a scratch gateway: a remote cell runs, its status dots follow
and its Canvas reads, all through the token port; `curl` to the token port with no token and a wrong
one is refused for HTTP, an upgrade and `/ws/pubsub`; a remote without a token works as before.

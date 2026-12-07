# fix: a remote host opted in with `phoneLink` joins the phone link (#3897)

## Why

The phone link is connected by the browser, and only to the server whose page it is on
(`RemoteHostControl.vue` → `/api/remote-host/*`). A remote host (#3506) is used through the grid,
so nobody opens its own page, and `/api/remote-host/*` is never forwarded. Its link is never
connected, and its sessions never reach the phone. The only way round it today is to open the remote's
own page and keep it open.

Connecting a remote means handing it the browser's parked session, refresh token included. For a WSL
host on the same machine that is no change; for a host behind `ssh -L` the token leaves this machine.
So it is opt-in, per host.

## The setting

A `remoteHosts` entry takes `"phoneLink": true`. Absent or `false`: nothing changes. Any other value
rejects the entry with a reason, like every other bad field.

## The design

The session never goes through the generic gateway, and `/api/remote-host/*` stays off the forwarded
list. Two local routes do the work on the server, which reads the opt-in from config.json itself:

- `POST /api/remote-hosts/phone-link { session }`: for every configured host with `phoneLink`, ask its
  `/api/remote-host/status`; when it is neither connected nor reconnecting, POST the session to its
  `/api/remote-host/reconnect`. Answers per host: `linked`, `already`, `reconnecting` or `failed`.
  The remote's own session blob in its answer is not passed back.
- `POST /api/remote-hosts/phone-link/disconnect`: POST `/api/remote-host/disconnect` to every opted-in host.

Both are POSTs, so the central same-origin gate covers them. The remote is called with its token header
(#3620), no Origin, and no redirects, as every other server-to-remote call here.

One host's link and unlink run in the order they reached the server, whichever tab sent them: a link
round paused between the remote's status and its reconnect must not land after a Disconnect and leave
the remote holding the token. The page also sends a Disconnect only after a link round it started.

The decision "reconnect or leave it" is a pure function over the remote's status answer
(`phoneLinkStep`), specced on its own.

## The browser

`RemoteHostControl.vue` asks the server to push the parked session after a successful connect, and
on every self-heal (page load, tab return, server reconnect) once the local link is connected. An
explicit Disconnect also disconnects the opted-in remotes. Failures are logged, never shown: the local
link's state is what the control reports.

## Known limit

A remote that restarts reconnects at the next self-heal of a page on the local server, not by itself.
Disconnect on the local page also disconnects a link someone connected from the remote's own page.

## Tests

- `remoteHostsConfig`: `phoneLink` true / false / absent / not a boolean.
- `phoneLinkStep`: connected, reconnecting, offline, malformed answers.
- Routes, with an injected fetch: only opted-in hosts are called; the session reaches `reconnect` only
  when the remote is down; a refused or failing remote is `failed` without stopping the others; no
  blob comes back; disconnect calls only opted-in hosts; a request without a session is 400.
- Route census: both routes listed as never forwarded.

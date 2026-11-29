---
title: Phone notifications when a coding agent needs you
nav_title: Mobile notifications
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 7
description: Web Push to your phone when a turn finishes or an agent stops to ask — how to leave your desk while parallel agents keep working.
---

# Mobile notifications (Web Push)
{: .no_toc }

- TOC
{:toc}

**When a task finishes — or stops on a permission prompt or question — your phone gets a push
notification.** Kick off a long task, walk away, and get pulled back when you're needed. Setup is
in two places: the **terminal side** and the **phone side**.

![Push notifications on a phone's lock screen — finished tasks and "Claude is waiting for your input"](../images/push-lock-screen.jpg)

- There are **two kinds** of push: a turn **finishing**, and a turn **blocking on input**
  (permission prompt / question).
- Pushes are sent **only while RemoteHost is connected**. The phone side is the companion web app at
  `mulmoserver.web.app`.

---

## 1. Terminal side (mulmoterminal)

1. Open the **RemoteHost** control in the toolbar (`phonelink` icon) and click
   **Connect (Google sign-in)**. A Google sign-in popup opens — sign in with the
   **same Google account** you'll use on the phone.
2. In **Settings → Web Push notifications**, turn on **Notify my devices** (off by default).

{: .note }
> This is **not** the **Google account** section in Settings — that one links a
> Calendar account for tools. Notifications use the **Connect** button in the RemoteHost panel.

The sign-in survives a server restart: the page reconnects on its own when it loads again, when the
tab wakes up, when its connection to the server comes back, or when the network comes back.

## 2. Phone side (mulmoserver PWA)

The entry point is the same on every phone: **[https://mulmoserver.web.app](https://mulmoserver.web.app)**
(or scan the **QR code** shown in the RemoteHost panel with your phone's camera). Sign in with the
**same Google account** as the terminal — but the steps **differ between iPhone and Android**.

### iPhone / iPad (iOS 16.4+)

On iOS, **Web Push only works from a PWA installed on the Home Screen** — you can't enable it
from a regular Safari tab, so **install first**.

1. Open [https://mulmoserver.web.app](https://mulmoserver.web.app) in Safari.
2. Tap **Share → "Add to Home Screen"** to install the PWA.
3. **Launch it from the Home Screen icon** and sign in with the same Google account as the terminal.
4. Tap **"Enable notifications"** and allow the permission prompt (this registers the device
   as a push target).

### Android

Android (Chrome) can enable push straight from the browser tab.

1. Open [https://mulmoserver.web.app](https://mulmoserver.web.app) in Chrome.
2. Sign in with the same Google account as the terminal.
3. Tap **"Enable notifications"** and allow the permission prompt.
4. (Recommended) Use the menu's **"Add to Home Screen"** to install the PWA — launching and
   delivery are more reliable that way.

## Not just notifications: watch and reply from the phone

The mulmoserver PWA is a **remote control**, not just an inbox. Get pinged, glance at the live
screen, send one word, and the agent keeps going — all without a laptop. You can also start a
new terminal in the session's directory, and give yourself one-tap chips for the sentences you
send most.

→ **[From your phone](phone.html)** covers all of it.

![The terminal viewed from a phone — live screen plus yes / no / ok / continue / stop quick replies](../images/remote-phone-terminal.jpg)

---

## When a push is sent

All four have to hold:

- RemoteHost is **connected** on the terminal side
- the **Notify my devices** toggle is on
- at least one **device has notifications enabled** on the phone side
- the moment is **a kind you asked for** — see below

A push is sent **even for the pane you are looking at**, because it assumes your phone is
elsewhere. (The attention [sound](features.html) is different: it stays quiet for the pane you are
looking at.) Hidden helper sessions MulmoTerminal runs itself, such as the translation worker, never
push.

## Which moments push, and how to choose {#kinds}

Two moments raise a push, and **Settings → Web Push notifications** has a checkbox for
each. Untick one and that moment stops notifying, while the other keeps working.

| Setting | Fires when | Looks like | How often |
|---|---|---|---|
| **Turn finished** | the agent finished replying and the output is unread | a check mark and `<dir>`, then the reply | once per turn |
| **Waiting for you** | the agent **stopped to ask** — a permission prompt or a question | a question mark and `<dir>`, then what it's asking | **once per prompt** |

Not every agent can raise both: **Waiting for you** comes from Claude Code and Codex only (Codex once its hook is trusted, and not for sessions MulmoTerminal starts with a prompt already typed in), and Grok
and Muse send neither. See [which agent reports what](agents.html#at-a-glance).

{: .warning }
> **"Waiting for you" is the one that can feel frequent.** It fires every time the agent stops
> to ask, so a long task that asks permission repeatedly sends a push each time. Each one is
> accurate — the session really is blocked — but if you only want to hear about finished work,
> untick it and keep **Turn finished**.

Turning the master toggle off silences everything without losing which kinds you picked.

A kind added in a future version stays **off** until you tick it, so an upgrade can't start
notifying you about something you never asked for.

### In `config.json`

The checkboxes write [`pushEnabled` and `pushKinds`](config.html):

```json
{ "pushEnabled": true, "pushKinds": ["finished"] }
```

`pushKinds: []` means no kind qualifies — the same silence as turning the toggle off, but it
remembers nothing. Leaving `pushKinds` out entirely sends both kinds.

## If nothing arrives

- Is **RemoteHost disconnected**? → Connect again.
- Notifications not enabled, or no device registered on the phone? → Enable them in the phone app.
- **Can't enable on iPhone?** → launch from the **Home Screen icon**, not a Safari tab
  (an iOS restriction).
- **Blocked the permission prompt?** → flip it back to "Allow" in the browser's site settings
  (the icon left of the address bar → Notifications).
- **Different Google accounts** on the terminal and the phone? → sign in to both with the
  same account.
- Getting the **same push twice**? Your phone may have an **old registration** left over —
  registering the device again in the phone app clears it.

---

← [Configuration](config.html) / [English guide index](index.html)

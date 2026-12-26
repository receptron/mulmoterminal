---
title: From your phone
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 8
description: Watch, reply to, and start Claude Code / Codex sessions from your phone.
---

# From your phone
{: .no_toc }

- TOC
{:toc}

Your agents keep working while you're away from the desk. The companion app —
**[mulmoserver.web.app](https://mulmoserver.web.app)**, a PWA you add to your home screen — is a
**remote control** for the MulmoTerminal running on your Mac: watch a session's live screen,
answer it, and start a new terminal, all from your phone.

![The terminal viewed from a phone — live screen plus quick replies](../images/remote-phone-terminal.jpg)

Everything here needs the **RemoteHost** link connected on the terminal side. That's the same
connection [Mobile notifications](notifications.html) uses, so if push already works you're set.

---

## Connecting

1. On the Mac, open the **RemoteHost** menu in the toolbar and press **Connect** — it signs in
   with your Google account.
2. On the phone, open [mulmoserver.web.app](https://mulmoserver.web.app) and sign in with the
   **same account**. Add it to your home screen so it behaves like an app.

The toolbar shows the link's state: **Online**, **Reconnecting…**, or **Offline** with the last
error. A laptop that slept or changed networks reconnects on its own; if it gives up, you get a
bell notification so you find out before the phone does.

### More than one machine {#several-machines}

You can connect several machines with the same Google account — a work Mac and a home Linux box,
say. Each one appears on the phone's host list as **MulmoTerminal — <machine name>**; tap the one
you want.

Each machine picks its own channel the first time it connects and keeps it in
`~/.mulmoterminal/remote-host.json`.

- **One machine shows another machine's sessions**: delete `~/.mulmoterminal/remote-host.json` on
  that machine and press **Connect** again. It then picks a channel of its own.
- **A machine you no longer use** disappears from the list after 30 days without connecting. To
  remove it sooner, tap the bin icon next to it on the phone (offline machines only). It comes back
  on its own if that machine connects again.

## What you see

Picking a session shows its **live screen**, headed with what the grid cell on the desktop
shows: the **directory**, the **git branch**, the AI **summary** of the session, and the
**prompt** that started the latest turn.

If that directory is a **GitHub repository**, its name links to the repo. The link goes to the
repository's front page rather than the current branch — a branch you haven't pushed, or one
that was deleted when its PR merged, would just 404.

Each row in the list is named by your **session note** when there is one, then the session's
**AI title**. A running session without either is named from its conversation — the title the
agent wrote, the latest prompt, the first thing you asked — and a brand-new one by where it runs
(`mulmoterminal · codex`). Its id shows only when there is nothing else to go on.

The list offers the **grid's terminals**. A session that survived a MulmoTerminal restart is
still viewable — the screen comes from tmux — but you can't type into it, because the process
that was relaying your keystrokes is gone.

## Answering

- **Quick replies** — tap **yes / no / ok / continue / stop** for the answer an agent is usually
  waiting for.
- **The agent's own suggestion** — when Claude offers a follow-up as dim ghost text, it appears
  as a chip. Your phone has no Tab key, so the chip is how you accept it.
- **Type** — the text box sends a line as if you'd typed it at the keyboard.

### A question Claude asked {#question-card}

When a Claude session stops to ask you something, the dialog it drew in the terminal also arrives
as a **card under the screen** — the question, and every choice as a button.

![The phone: the terminal above still showing Claude's own dialog, and below it a card offering the same two questions as buttons](../images/phone-question-card.png)

Tapping a choice presses the arrow keys and Enter in the real dialog, the same way the desktop's
[question pane](features.html#question-pane) does. The dialog above stays where it is and updates
as the answer lands, so whichever end you answer at wins.

- **Ask several at once and each gets its own group**, as the screenshot shows. The button under
  them goes when every question has an answer.
- **A question on its own can be answered in your own words.** A text box appears under its
  buttons, for the dialog's own **Type something** row. Several questions at once, or a
  multi-select one, get buttons only.
- **Nothing to turn on.** The desktop's question pane is off until you ask for it, because it lets
  a pane type into a terminal you are sitting at. The phone is the opposite case: it has no arrow
  keys, so without the card the question could not be answered from here at all.
- **Claude sessions only**, and only for questions Claude asked with its question tool. A
  permission prompt is a numbered menu like any other, and you answer it by tapping its number.

### Your own phrases (quick commands) {#quick-commands}

The replies above are short. For the sentences you send over and over — "PR作って",
"マージして", "テスト通して" — add your own chips.

**Settings → Phone quick commands.** Give each one a **label** (the chip's face, keep it
short) and the **text** it inserts. They're empty until you add some, so nothing appears on the
phone until then.

**Tapping a chip fills the input box — it does not send.** You still press send, so a mistap
costs nothing and you can edit before committing.

You can also limit a chip to the kinds of session it suits. Under **Offer to:**, tick the agents
it suits (`claude`, `codex`, `antigravity`, `grok`, `muse`, `copilot`, `cursor`) or `shell`, and it
only appears there. Leave every box unticked and it appears everywhere — which is what you want for
"マージして", while `git status` belongs to a shell alone.

The same list lives in [`quickCommands`](config.html) in `~/.mulmoterminal/config.json` if you'd
rather edit the file.

## Starting a new terminal

From a session you're viewing, you can start **another** terminal in the **same directory** —
a plain **shell** or any agent MulmoTerminal can start (Claude, Codex, Antigravity, Grok, Muse,
Copilot, Cursor), as far as the phone app offers them. It's the fastest way to act on something you just
read on the screen without walking back to the Mac.

You choose the program; you don't choose the directory. It's always the directory of the
session you were looking at, and the phone never sends a path — that's deliberate, so a phone
(or anything that got hold of your account) can't start a process wherever it likes.

{: .warning }
> **A MulmoTerminal browser tab has to be open on the Mac.** The grid of terminals lives in the
> browser, so that tab is what actually opens the new cell — the host cannot do it alone. With
> no tab connected the phone tells you so instead of failing quietly.

The new terminal appears on the Mac's grid and in the phone's session list.

## Closing a session {#close}

When a session is done, tap the **×** on its row in the terminal list, then **Close** to confirm. The agent
ends, the row goes, and so does its cell on the Mac. No browser tab has to be open there.

- A session that is **still working** can be closed too. The confirmation says so, because its work stops.
- **A worktree is kept.** To remove one, close its cell on the Mac, where you are asked about unsaved work.
- The conversation stays on the Mac's disk, so you can resume it there later.
- There is no **×** while the Mac is offline, or when its MulmoTerminal is too old to close sessions from the phone.

## Notifications

Getting pinged when a task finishes — and the iOS/Android setup — is its own page:
**[Mobile notifications](notifications.html)** — including [which moments push](notifications.html#kinds), if they feel too frequent.

---
title: Mulmo Apps and MulmoKit — the apps on the Canvas, and making your own
nav_title: Mulmo Apps and MulmoKit
layout: default
parent: Extensions
grand_parent: English
nav_order: 7
description: What a Mulmo App is (an app the agent calls as a tool and that answers with a GUI on the Canvas), what MulmoKit is (the kit for building one), which Mulmo Apps come with MulmoTerminal, and the three things you can do with them — use one, install one, or make one and give it to other people.
---

# Mulmo Apps and MulmoKit

A **Mulmo App** is an app that answers with a screen instead of text. The agent in a cell calls it
as a tool, and what it returns is drawn on the [Canvas](glossary.html#gui-panel) beside the cell —
a chart, a form, a document, a photo editor, a spreadsheet. You can also open one yourself, without
the agent.

**MulmoKit** is the kit for building Mulmo Apps. MulmoTerminal and
[MulmoClaude](https://github.com/receptron/mulmoclaude) are both built on it, so one Mulmo App runs in
both.

![A Mulmo App on the Canvas: a weather forecast drawn by @gui-chat-plugin/weather, called from a cell in the workspace](../images/installed-plugin-canvas.png)

{: .note }
> Mulmo Apps used to be called **plugins**, and the commands, settings and code still say so:
> `mulmoterminal plugin add`, **Settings → Installed plugins**, the `plugins` tool group. In this guide
> "plugin" and "Mulmo App" mean the same thing.

## What a Mulmo App is made of {#parts}

| Part | What it does |
|---|---|
| **A tool** | What the agent calls: a name, a description of when to call it, and the arguments it takes. The code behind it runs in the MulmoTerminal server. |
| **A View** | The card that draws the tool's answer on the Canvas. Its buttons can call the tool again, so the card is something you use, not only look at. |

One Mulmo App is one npm package (or one GitHub repository). It follows
[gui-chat-protocol](https://github.com/receptron/gui-chat-protocol), the contract between an app and
the host that runs it, which is why the same package loads in MulmoTerminal and MulmoClaude.

## MulmoKit {#mulmokit}

| Piece | What it is |
|---|---|
| [`gui-chat-protocol`](https://www.npmjs.com/package/gui-chat-protocol) | The protocol: the types a Mulmo App is written against, and the runtime a host hands it (its own data folder, a `fetch`, a logger) |
| [`create-mulmoclaude-plugin`](https://www.npmjs.com/package/create-mulmoclaude-plugin) | The scaffold: `npx create-mulmoclaude-plugin <name>` writes a working sample app to start from |
| [`@mulmoclaude/core`](https://www.npmjs.com/package/@mulmoclaude/core) | Shared building blocks, including the installer and loader MulmoTerminal and MulmoClaude both use |

## The Mulmo Apps MulmoTerminal ships {#bundled}

These are there from the start, with nothing to install:

- **Documents and pages** — Markdown documents, HTML pages, forms
- **Data** — spreadsheets with formulas, charts, collections (and the accounting books), Google Calendar
- **Images and media** — image generation, photo retouch, layered image layout, vector drawing and
  animation, video editing, MulmoScript videos and slides, jingles
- **3D** — ShapeScript models and solid (B-rep) parts

The [Feature list](feature-list.html) describes what each one does.

## Three things you can do {#three-ways}

### 1. Use one {#use}

- **Ask the agent.** "Make a chart of this CSV", "retouch ~/Desktop/a.jpg" — it calls the app, and
  the card appears on the Canvas. Which cells have which apps follows the folder the cell was started
  in ([Which directory to launch in](basics.html#launch-dir)); in the workspace, Claude, Codex and
  Copilot cells have all of them.
- **Open it yourself.** The Canvas's **Apps** button lists the apps you can open there (tools that
  publish or act in your account are left out); pick one and fill in its form.
- **From a shell.** `mulmoterminal app list`, then `mulmoterminal app <name> '<arguments as JSON>'`.

More: [Installed plugins → Which cells get the tool](installed-plugins.html#which-cells).

### 2. Install one {#install}

Someone else's Mulmo App, published on npm or as a GitHub release, is installed into your
[workspace](glossary.html#workspace):

- **Settings → Models & servers → Installed plugins**: type the package name (or
  `github:owner/repo#tag`), press **Check**, then **Install**.
- Or in a terminal: `npx mulmoterminal@latest plugin add <npm name | github:owner/repo#tag>`.

A running MulmoTerminal picks it up in a moment. It goes into the workspace's plugin ledger, the one
MulmoClaude reads too: when both apps use the same workspace, it is in both, with one set of saved data.

More: [Installed plugins](installed-plugins.html) — which cells get it, where its data lives, how to
remove it, what to check when it does not load.

### 3. Make one and give it to others {#make}

You do not need to know the code to start. In **Settings → Installed plugins**, press **Make a
plugin** (or ask an agent in a cell to make a Mulmo App with you). The bundled skill
`mulmoterminal-plugin-create` then:

1. asks what the app is for, one question at a time — when the agent should call it, what it needs to
   be told, what the card should show — and shows you the whole plan to approve;
2. writes the app from the MulmoKit scaffold in the cell's folder and builds it;
3. installs it into your workspace and calls it, so its card opens on the Canvas;
4. after every change you ask for, builds, installs and tries it again.

To give it to other people, publish it in one of two ways:

| Way | What you do | What they type to install it |
|---|---|---|
| **GitHub release** | Put the folder in a GitHub repository with its lockfile (`yarn.lock` or `package-lock.json`) committed, then push a tag of the version in `package.json` (`git tag v0.1.0 && git push origin v0.1.0`). The scaffold's release workflow builds it and attaches the package to the release; it stops when the lockfile is missing or the tag does not match the version ([Publishing](installed-plugins.html#publish)). | `github:you/my-app#v0.1.0` |
| **npm** | `npm publish --access public` in the folder (it asks for your npm login and a one-time code). | `@you/my-app` |

They paste that into **Settings → Installed plugins** in MulmoTerminal, or run
`npx mulmoterminal@latest plugin add …`; MulmoClaude users install it the same way from MulmoClaude.
Ask the agent to share the app and it helps with either way, asking before each step that creates or
publishes anything; an npm publish you run yourself, since it asks for your login and a one-time code.
How far it goes is in [Let an agent build it with you](plugin-development.html#skill).

More: [Plugin development](plugin-development.html) — how an app is installed, loaded, called and
drawn, the development loop, and what to check when it does not show up. For the code itself, start
from the scaffold's README and gui-chat-protocol's
[Build a Mulmo App](https://github.com/receptron/gui-chat-protocol#build-a-mulmo-app).

## Related

- [Installed plugins](installed-plugins.html)
- [Plugin development](plugin-development.html)
- [Shared apps](shared-apps.html) — a different thing: an app other people use **in a browser**,
  with its data kept online. A Mulmo App runs inside MulmoTerminal or MulmoClaude.
- [Glossary: Mulmo App, MulmoKit](glossary.html#mulmo-app)

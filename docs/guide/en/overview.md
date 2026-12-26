---
title: Work from the Overview alone — ask, answer, and leave the rest
nav_title: Work from the Overview alone
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 10
description: Write what you want done in your own words. Agents split it into issues, implement them, have them reviewed and merge them, and ask you on one screen only when something is yours to decide, with the background and a recommendation. Several projects at once. Setup, what the screen shows, an example day, and what to do when it does not work.
---

# Work from the Overview alone
{: .no_toc }

You can move your projects forward from **one screen**, without going round the terminals.

1. **Ask.** Write what you want done, as you would say it. One thing or many, for any of your projects.
2. **Answer.** You are asked only when something is yours to decide, with the background and a recommendation.
3. **The rest goes on.** Agents split it into issues, implement, review and merge.

```mermaid
flowchart LR
  A["You:<br>write what you want done"] --> B["Split into issues"]
  B --> C["Implement"]
  C --> D["Another agent<br>reviews"]
  D -->|something to fix| C
  D -->|LGTM and CI passed| E["Merge"]
  E --> F["Next issue"]
  C -.->|something to decide| Q["You:<br>answer on the Overview"]
  Q -.-> C
```

1. TOC
{:toc}

## Your part, and what is not {#your-part}

| You do | You need not |
|---|---|
| Write what you want done | Write issues, split them, or put them in order |
| Answer what is yours to decide | Open terminals to see how far things are |
| Answer permission prompts, such as running a command | Ask for reviews, or pass on what they found |
| Say whether a release goes out, and publish the package | Merge, or tidy up the working folders |

## Setting up {#setup}

Once per project. It works for repositories on GitHub.

1. **Sign in to `gh`.** Run `gh auth status` in a terminal, and `gh auth login` when it says you are not signed in.
2. **Save the project's folder.** When it is among the launcher's saved directories, this is done already.
3. **Say how it is reviewed.** Put this line in `.mulmoterminal.json` in the project's folder:

   ```json
   { "review": {} }
   ```

   Codex then reviews, and a pull request is merged once its newest change has one LGTM and every CI check has passed.
   Without Codex, write `{ "review": { "reviewer": "claude" } }`.

When the file has something in it already, add `"review": {}` inside. The number of rounds and the rest are in
[the setup in full](issue-to-merge.html#setup).

**To try it out,** ask for one small thing, such as "Fix the typos in the README of shop".

## Opening it {#open}

Press the **inbox icon** at the left of the toolbar. It carries a number when something waits for you.
Close the screen with the **×** at the top right, or Esc.

![The Overview. From the top: a heading saying that nothing needs you, the box for what you would like done, the issues in progress, next and done, and one line per project](../images/overview-working-en.png)

From the top, it has four parts.

| Part | What it shows |
|---|---|
| **Waiting for you** | What has stopped for your answer, from every project |
| **What would you like done?** | The box to ask in |
| **Issues** | What is in progress, what is next, and up to five that were done last |
| **Projects** | For each project, how many agents work and how many wait for you |

When it says "Nothing needs you right now", there is nothing to do. Close it and get on with something else.

## Asking {#ask}

Write under **What would you like done?** and press **Send**.

```
Let the monthly report in shop be saved as CSV too, and give its settings
screen a dark mode. There is a typo on the pricing page of website: fix it.
```

- A Claude cell starts, splits what you wrote into issues and files them on GitHub. An issue that asks for the same already is not filed twice.
- The issues appear in the list below in a while. **Two at a time** are worked on, over all your projects together, and the others start as places
  become free ([change the number](config.html#max-issue-sessions)).
- You can send the next request before these are done.

**Anybody can read the issues of a public repository.** Leave out names, passwords and whatever else should not get out.

For issues that exist already, write "Get #12 and #15 of shop done" here.

## Answering {#answer}

Three kinds of cards appear under "Waiting for you". Agents that have stopped (1 and 2) come first, the longest wait at the top, and cards about issues (3) follow.

![Three cards on the Overview: a question with its background and two choices, a session stopped on a permission prompt, and an issue written by somebody outside the project](../images/v17.6.0-overview-en.png)

**1. A question.** It says what to decide, why, and what each choice leads to. The one with the blue border is **recommended**.
Press your choice: the answer reaches the agent and the work goes on. When none fits, write under **Answer in your own words** and press
**Answer with this**. "Either is fine, take your recommendation" or "Tell me more about why first" will do.

**2. "It has stopped for a decision only its terminal can take".** Usually this is a permission, such as whether a command may run.
Press **Open the terminal** and answer there.

**3. A word about an issue.** An issue in the queue waits for you.

| The card says | What to do |
|---|---|
| Someone outside the project wrote this | Read it, then **Start work on it** or **Take it off the list** |
| The agent working on it stopped before the work was merged | **Go on with the work**, which continues the same conversation |
| Its pull request was closed without being merged | **Take it off the list** when it is not wanted any more |
| Work on it could not be started | Put right what the card names, then **Start work on it** |

An issue written by somebody outside the project does not start until you decide. A stranger who files an issue in your public repository sets nothing going.

## Releases too {#release}

Once enough has been merged, the next release can be prepared for you as well. In the folder of a project you want this for, write in
`.mulmoterminal.local.json`:

```json
{ "release": {} }
```

It begins when **20** pull requests have been merged since the last release, or when there is at least one and **14 days** have passed.
An agent reads every change, chooses the version, writes the changelog and what else belongs to it, opens a pull request and has it reviewed. Then you are asked here:

![The card that asks whether a release goes out: the main changes, what to watch for when upgrading, and the choices "Release it" and "Not yet"](../images/overview-release-en.png)

- **Release it** merges and tags it, and gives you the publish command. **You publish the package yourself.** When the repository has a
  workflow that publishes, the workflow does it, and the question says so.
- **Not yet** closes the pull request. You are asked again once more changes have gathered.
- That nothing is released without your answer is an instruction to the agent, not a technical lock. Try it with one project first.

Other numbers, and what to mind when several people work on the repository, are under
[Releases that are prepared by themselves](config.html#dir-release).

## An example day {#a-day}

- **Morning.** You write three wishes into the Overview and send them. They become five issues, and two of them start.
- **Later.** You do other work. The icon shows a **1**: "How should logins be kept?" The reason for the recommendation convinces you, so you press it and close the screen.
- **Noon.** Three issues are done. You add an idea for another project.
- **Evening.** "Should shop 2.4.0 go out?" You read the main changes, press **Release it**, and publish with the command you are given.

Away from the computer, a [notification on your phone](notifications.html) tells you, when you have set that up.

## Closing the browser, restarting {#away}

Work that the queue started goes on with the browser closed. After a restart of MulmoTerminal or of the computer, once MulmoTerminal runs
again, unfinished work goes on in the same conversation. Nothing moves while the computer sleeps or MulmoTerminal is stopped.

## When it does not work {#troubleshooting}

| What you see | What to do |
|---|---|
| You sent a request and no issues appear | Look at the Claude cell that started. In a folder that is new to it, Claude first asks whether you trust it. Answer, then send again: what you wrote is still in the box |
| You are asked about missing review settings | Step 3 of [the setup](#setup) is not done. Say that they may be added, or write them yourself |
| An issue stays at "Next, once a place is free" | It waits for the ones before it. See whether one of them has a card at the top and waits for you |
| "Your answer was not typed in" | That terminal is scrolled back, split, or not running. Put it right through **Open the terminal**, then answer again |
| An agent asks something in its text, and there is no card | A question that is only written at the end of a reply is not listed here. Answer it in its cell |
| You want to take a request back | Before it starts, ask for it in a workspace cell: "Take #15 out of the queue". When it is in progress, close its cell, then press **Take it off the list** on the card that appears |
| No release is prepared | It waits while the queue works on that repository. See also whether **Settings → Directory settings** lists `release` under *ignored* |

## More {#more}

- [Hand an issue to agents and get it merged](issue-to-merge.html): the review rounds, how the queue works, what Codex may do, the cleanup
- [Asking you to decide: `askUser`](pane-tools.html#asking-you-to-decide-askuser): the question cards in detail
- [Releases that are prepared by themselves](config.html#dir-release)
- [Mobile notifications](notifications.html)

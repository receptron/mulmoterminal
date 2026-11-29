---
title: Blueprints (experimental) — a guide for testers
nav_title: Blueprints (experimental)
layout: default
parent: Extensions
grand_parent: English
nav_order: 4
description: How to try the experimental Blueprints feature — setup, a first build, what we would like you to try, and how to report back.
---

# Blueprints (experimental) — a guide for testers
{: .no_toc }

Blueprints interviews you about the app you want, writes the answers up as a specification, and then has Claude Code build it from that specification step by step. It handles documents as well as apps: making a house style, writing, polishing, reviewing, verifying and asking ([Documents](#documents)). It stops only for what a person must decide — approving the specification, anything that costs money, publishing — and otherwise runs to the end on its own.

> **Experimental.** Both the screens and what they do are still changing.

1. TOC
{:toc}

---

## What you need

| | Needed |
|---|---|
| Everyone | Node.js 22.13 or later, `yarn`, a signed-in Claude Code (`claude` runs), git |
| Only to try Firebase | A Google account, a Google Cloud billing account you can attach a payment method to, the Firebase CLI (`firebase`), `gcloud`, JDK 21 or later (on macOS, `brew install openjdk@21` is enough) |
| Only to try Cloudflare | A Cloudflare account (a free one is enough). `wrangler` comes with the project; there is nothing else to install |
| Only to try Supabase | Docker Desktop (running), a Supabase account and a Cloudflare account (free ones are enough). The Supabase CLI and `wrangler` come with the project |

Start with a local build (no Firebase). It stays entirely on your machine and needs no cloud setup or spending.

> **Claude usage**: a build starts a Claude Code session for every step, so it uses noticeably more than an ordinary chat.

> **Language**: the Blueprints screen follows MulmoTerminal's display language. This page uses the names an English screen shows. See [Known limitations](#known-limitations) for the details.

## Running it

```bash
npx mulmoterminal@latest
```

Open `http://localhost:34567`. If the top bar's **More features** menu (the `widgets` icon) lists **Blueprints**, you are ready.

- **Only one MulmoTerminal per machine runs blueprints.** Start a second one and it can show the builds but refuses any change with "Blueprints on this machine are run by the MulmoTerminal on port …".
- A step's agent does not appear in your usual grid; the Blueprints screen shows what it is doing.

## Trust a folder for the builds first {#trust}

The agents work with nobody watching, so Claude Code's "Do you trust this folder?" prompt would stop them for good. A build can therefore only start **inside a folder Claude Code already trusts**. Do this once:

1. Make a parent folder for your trials, e.g. `mkdir ~/blueprint-trials`.
2. Run `claude` in it, answer yes when it asks whether to trust the folder, and quit.
3. For each build, use a folder inside it. A folder that does not exist yet (e.g. `~/blueprint-trials/library`) is made when you press **Start**; a new folder takes its parent's trust, so there is nothing more to trust. `~` means your home folder and can be typed into the field as it is (on Windows, `~\blueprint-trials\library` and `C:\Users\<you>\blueprint-trials\library` are the same folder).

If you skip this and **Start** is refused because the folder is not trusted, press **Open Claude Code here** under the message. Claude Code opens in a new terminal in the folder whose trust counts — the folder itself, or its parent when the folder is still to be made — and asks whether you trust it. Answer it yourself, then come back to Blueprints: what you had filled in is put back, so you only press **Start** again. A build that stops for the same reason partway through (for example, when a step made the folder a git repository) shows the same button on its run view; after answering, select the build and press **Try again**.

> **Do not `git init` the build folder.** A folder that becomes a git repository no longer inherits its parent's trust, and a later step stops. Add git after the build is done if you want it.

## Your first build: "おうち図書館" (home library)

A small app that records the books in your house and who has borrowed which, built and run on your own machine.

1. **More features** → **Blueprints** → **New build**.
2. Under **Start from an example**, press **Use this example** on **Home library**. It fills in **What to make** (Build anything), **Built on** (Local) and the answers to the questions.
3. **Project folder** is filled in with a new folder for this example, in a place Claude Code already trusts, such as beside your recent builds. If it stays empty (the first time, for instance), enter something like `~/blueprint-trials/library`. Press **Start**: the folder is made and the build begins.
4. Once the first step has written the specification, the build stops at the **specification screen**. This is the part that matters most.
   - Read the specification, and look at anything under **Not decided yet**.
   - To change something, write it in the box underneath and send it (e.g. "let me delete a book too"). The agent revises the specification and replies.
   - When you are happy with it, press **Approve**.
5. The steps then run in order. For the step in progress you see what the agent is doing and how long it has taken. In the list on the left, the builds waiting for your approval or answer, and those that stopped, gather at the top under **Waiting for you**. A build you no longer want to see can be moved out of the way with **Put away** at the top of its page; it goes into the closed **Put away** group at the bottom of the list, nothing is deleted, and **Back to the list** returns it.
   - **Has a question for you**: write an answer and press **Send**. When the agent offers choices, each is a button with what picking it costs; the one it would pick is marked **Recommended**. Pressing a button answers with it, and you can still write your own answer instead.
   - **Work list**: a build that works through a list of targets one at a time (such as tidying an existing repository) shows that list under the current step: each target's order, title and status — to do, in progress, needs your decision, done or left alone. The one waiting for your decision is tinted. Click a row to see why it was chosen, how it will be proved, its files, its pull request and any note.
   - A step whose check fails compares its earlier failures and repairs itself. A step waiting for another build's folder resumes by itself when that build stops. If a step still stops, read **What the check reported** and press **Try again**.
   - Just before the end comes a **Security check** step. The agent reviews what was built against the OWASP Top 10 (a standard list of web security risks), fixes what an attacker could use, adds tests, and writes its report to `.blueprint/security-review.md`. The check then starts the app, sends it the kinds of request an attacker would (for example, a change sent from another site, or a broken JSON body), and passes only if each is refused. It also checks the dependencies for known holes (`yarn audit`). On Firebase this step comes before publishing to production; it ends by publishing the fixes to the development project again and checking that the page still shows.
6. **Every step is done.** means you are finished. Right under it is **how to start using the app** (`.blueprint/start-here.md`): how to start it (`yarn start`) and the address to open, a checklist that tries each must-have in turn, and where the data lives. Work down it. The folder's `README.md` has the details. On Firebase it gives the production URL and how to make the next change (try it on dev, then publish).

## What we would like you to try

As much as you have time for — and tell us which ones you did.

**The main path**
- [ ] Build the home library to the end, and the app it made works
- [ ] Talk to the specification screen and see the specification change (a few rounds)
- [ ] Build one more example: **Household budget**, **Team task board** or **Quote maker**
- [ ] Without an example, choose **Build anything** and build something you actually want

**Stopping and resuming**
- [ ] Answering a question lets the build carry on
- [ ] **Do not do this** at an approval stops the build there
- [ ] Stopping MulmoTerminal in the middle of a step and starting it again retries that step and carries on
- [ ] The instructions in the questions are enough to do what they ask without getting lost

### From a collection to an app {#from-collection}

Start from one of MulmoTerminal's collections (or a shared app) and build an app you own as code, on Local, Firebase, Cloudflare or Supabase. Choose **Turn a collection into an app** under **What to make**, then pick the collection to start from. The collection itself is not changed.

The whole procedure — what is copied, the check before personal data is copied, how the records move, and what to do when the source changes — has its own page: [From a collection to an app](from-collection.html).

### Documents {#documents}

Choose one of the kinds under **A folder of documents** in **What to make**, and the blueprint works on documents instead of an app. No base is asked for: document tasks have only the one. Writing is checked with chaff, which the build fetches by itself, so there is nothing to install.

1. Make the folder that holds your documents inside a trusted parent (see [Trust a folder for the builds first](#trust)).
2. Choose one of these kinds:

| Kind | What it does |
|---|---|
| **Make a style (from model texts)** | Takes "how we write here" from model texts and turns it into rules the machine checks (`chaff.yaml`) and a guide for writers (`STYLE.md`) |
| **Write a document (to your style)** | Writes the document you ask for, part by part, following the folder's style |
| **Polish documents (without changing what they say)** | Makes existing documents easier to read without changing what they say; the originals are kept. Choose the kind of document (a report, a blog post, a manual, a contract, an FAQ, a paper, a speech and many more) and it also checks what that kind needs: the conclusion first, a deadline on each request, who must do what by when. Anything that would need adding is not written in; it is listed as a question for the writer |
| **Read documents closely (find contradictions and gaps, propose fixes)** | Finds contradictions and gaps in a contract or a policy, quoting the text; if you choose, writes the fixes to a separate file |
| **Check documents (dates, weekdays, order and totals, by machine)** | Finds wrong dates, weekdays, order and totals in an itinerary or an estimate |
| **Summarize (every sentence backed by the original)** | Summarizes long documents to the length you choose. Every sentence carries a quotation, and the machine checks the quotations, that no part was silently dropped, and that every number appears in a quotation |
| **Align terms (a glossary, given to chaff)** | Collects the terms the documents define, terms defined twice, and words spelled more than one way, into a glossary. If you choose, the spellings to use go into the folder's `chaff.yaml`, so chaff reports the other spellings from then on. When it finishes, **What to do next** offers polishing the same documents, which corrects the spellings |
| **Bring chaff into a document folder (shelve today's findings)** | Sets chaff up in an existing folder: a `chaff.yaml` for the kind of documents, and today's findings shelved so that only new ones are reported. If you choose, it also adds a GitHub workflow that shows new findings on a pull request's lines (offered only when the folder is the top of a git repository). Work through the shelved findings from **What to do next**, or later by choosing **Fix the shelved findings too** when you polish that folder |
| **Compare versions (a side-by-side table)** | Pairs the articles of an old and a new version of a contract or a policy, and makes a table of what changed, was added or was removed. Whether an article changed is decided by comparing its text by machine |
| **Ask your documents (with where each answer is written)** | Answers your questions about a document, saying where in it the answer is written |

3. Fill in the form. Clicking **Project folder** offers the folders of your earlier builds and the folders saved in MulmoTerminal (typing a path works too). Questions that name files, such as the documents to review or to polish, have **Pick from the folder** under them: it lists the files in the folder, and clicking one adds it (one per line; typing works too).
4. Press **Start**.
5. When the build stops with **Needs your approval**, open the files under **Read these before approving** (the findings, the brief, the outline and so on). To change something, or to answer the brief's open questions, write it under **Send changes or answers**: the agent edits those files and replies. An answered question leaves the open questions, and the next step uses the answer as a fact. Press **Approve** once you have read them.
6. When it finishes, the report (what was found, what was checked, what was left) is shown on the Blueprints screen, with a list of the files the build changed; click one to open it. A task that keeps the originals (polishing, for one) also shows each document against its original: what was taken out and put in, with the unchanged parts folded away.

**No documents of your own?** **Start from an example** has document examples under **A folder of documents**. Choosing one fills in a new folder, and **Start** puts its sample documents there. (If you pick an existing folder instead, a different file with the same name already in it stops the start.) The examples:

- Reading closely: an outsourcing contract; an online shop's terms of service
- Checking: an itinerary; a quote
- Comparing: a revised service contract; a revised travel expense regulation
- Asking: the expense claim guide; the leave regulation and guide
- Summarizing: an expense guide; a study report for a department head
- Aligning terms: a remote-work regulation and its guide
- Bringing chaff in: help pages
- Polishing: a company notice; a report as a report; a blog post as a blog post; an English blog post; a procedure as a procedure; a regulation as a regulation
- Making a style: from company procedure texts
- Writing: a guide for new staff

**After making a style.** In that folder, **What to do next** offers writing and polishing with the style. Choosing one opens the new-build form with the same folder and **This folder's style** already chosen; read the questions and press **Start**. **This folder's style** is offered only where it can work: writing needs both `STYLE.md` and `chaff.yaml`, polishing needs `chaff.yaml`, and **Also follow the guide's rules (STYLE.md)** needs `STYLE.md`. When a file is missing, the question is not asked. After writing, **What to do next** offers polishing the new documents with the same style and **Also follow the guide's rules (STYLE.md)** already chosen: chaff checked every part while it was written, so following the guide is what is left.

- [ ] **Check documents**: given an itinerary or an estimate, the report lists a weekday that does not match its date, events out of order or overlapping, and a total that is not the sum of its lines. Try an itinerary with a wrong weekday and a wrong total on purpose, and see both reported
- [ ] **Read documents closely**: a contract's or a policy's references to articles that do not exist, and its contradictions, come back with quotations from the text. Where chaff got something wrong (a finding the review dismissed, or a structure problem chaff missed), a draft report to chaff is left in `.blueprint/chaff-feedback/`. Nothing is sent: read it and decide whether to send it
- [ ] **Ask your documents**: a question is answered with where in the document the answer is written

### Cloudflare

The Cloudflare base builds an app made of a Worker (the API), D1 (SQLite data) and a Vue screen served by the same Worker. Until the end it runs only on your computer, with `wrangler dev`. The **Publish to Cloudflare** step publishes it, after your approval. To publish, you sign in to Cloudflare yourself with `yarn wrangler login` (the blueprint never handles an API token). Anyone with the URL can open a published app, so decide while the spec is being written how people sign in and what a signed-out visitor may see.

- [ ] Build **Build anything** on Cloudflare: it runs locally with `yarn start`, and the same way at the published URL
- [ ] The start page shows the published URL and a checklist of what to try

### Supabase

The Supabase base builds an app whose data, sign-in and permissions live in Supabase (Postgres), with a Vue screen served from Cloudflare. The screen reads and writes Supabase straight from the browser, so who may read or write what is decided per table by row level security (RLS). The spec says, for every table, who may read, add, change and delete. Until the end it runs only on your computer, against the Supabase stack in Docker that `yarn start` starts. The security check runs Supabase's own security linter, and also tries every table as a signed-out visitor and as a signed-in user who owns nothing, passing only what the spec allows. Publishing is the **Publish to Supabase and Cloudflare** step, after your approval. You create the Supabase project yourself (the free plan is enough), and run `yarn supabase login`, `yarn supabase link` and `yarn wrangler login` yourself (the blueprint never handles a password or a token).

- [ ] Build **Build anything** on Supabase: with `yarn start` you can sign in and use it locally, and a second account cannot see the first one's data
- [ ] It works the same way at the published URL, and the start page shows the published URL and a checklist of what to try

### Firebase (only if you know your way around it)

The Firebase base uses two Firebase projects, one for development and a separate one for production, and needs the pay-as-you-go (Blaze) plan. So far only **publishing to the development project** has been verified. Please do not approve publishing to production.

- [ ] With the **Mini social network** example, you can sign in with Google to the app published to development
- [ ] With **An internal business app** on Firebase, the **Ringi (requests and approvals)** example refuses an account outside the company domain, and the refusal screen is clear
- [ ] When asked to do something in a console, the steps in the question are enough

## When something goes wrong

| What happened | What to do |
|---|---|
| **Start** is refused with "Claude Code does not trust … yet" | Press **Open Claude Code here** under the message and answer the trust prompt (see [Trust a folder for the builds first](#trust)). Also check that the folder has not become a git repository |
| **Start** is refused with "… does not exist. A new folder is made only inside a folder that already exists." | Only the last folder of the path is made. Create the parent first, or choose a place inside an existing folder |
| A step stopped | It tried five times by itself and the check still fails. **What the check reported** says why; **Try again** sends it back to repairing |
| A change is refused with `… run by the MulmoTerminal on port …` | Another MulmoTerminal on this machine is running the builds. Use that one, or stop it |
| You want to clear a build's record | Delete that build's folder under `~/.mulmoterminal/blueprints/runs/`. The app's own folder is left as it is |

## How to report

Comment on [issue #2246](https://github.com/receptron/mulmoterminal/issues/2246) with what worked as well as what did not. It helps to include:

- The MulmoTerminal version (`npx mulmoterminal --version`)
- The base, what you chose under **What to make**, and the example you used (or a summary of what you wrote yourself)
- What you did, what happened, and what you expected
- Screenshots, with the build's URL (`http://localhost:34567/blueprints/…`)
- For a stopped step, the text of **What the check reported**

> Before posting, hide anything you would rather not share — email addresses, project ids, folder paths.

## Known limitations {#known-limitations}

- Publishing to Firebase production (the **Publish to production** step and the steps after it) has not been verified for real yet.
- The console steps can drift out of date when the Firebase console changes. If one does not match, tell us which screen and what differed.
- The check after publishing catches a blank page, but can miss an app stuck on its loading screen.
- The **Marketplace** (installing packs from elsewhere) is a prototype; there is no official list yet.
- **Screen language.** The Blueprints screen's own text (buttons, statuses, refusals) follows MulmoTerminal's display language (Japanese, English, Korean, Simplified and Traditional Chinese). The bundled packs' content — the kinds, their questions, step names and examples — is in Japanese on a Japanese screen and in English on every other.
- **Document language.** The documents themselves can be in English: **Make a style** offers English as the language, and chaff checks English text too. The example **Polish an English blog post** works on an English post.
- **Report language.** What the agent writes to you — reports, questions, replies — is in the **Report language** you pick on the new-build form. It starts as the screen's language, so you can, for example, polish an English document and read the report in Japanese. The documents keep their own language, and a task continued from **What to do next** keeps the same report language.

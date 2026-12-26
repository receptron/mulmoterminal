---
title: MulmoOffice — documents, spreadsheets and slides without the terminals
nav_title: MulmoOffice
layout: default
parent: Essentials
grand_parent: English
nav_order: 9
description: Ask in your own words for documents, spreadsheets and slides, change them, and go back to an earlier version, with no terminal in sight. Lists of customers or tasks too. Opening it, starting from an example or from a file you have, changing things, versions, and what to do when stuck.
---

# MulmoOffice
{: .no_toc }

A screen for having an agent make documents and spreadsheets **without the terminals**. No commands needed.

- Ask as you would say it: "Write the minutes of last week's meeting."
- What is made stays under **Documents**, to open and go on with at any time.
- You can go back to an earlier version, so there is no harm in trying a change.

It is another face of the same app as MulmoTerminal. There is nothing more to install.

1. TOC
{:toc}

## Opening it {#open}

Press the name at the top left of the toolbar (**MulmoTerminal**) to switch to **MulmoOffice**. Press it again to go back.

To open MulmoOffice from the start:

```bash
npx mulmoterminal@latest --office
```

Three things are listed at the top left.

| Place | What is there |
|---|---|
| **Documents** | The documents, spreadsheets and slides you had made |
| **Collections** | Lists that grow, such as customers, tasks or expenses |
| **Chats** | A new chat, and the earlier conversations |

The agent is Claude Code. When you do not have it yet, see [Getting started](getting-started.html).

## Start from an example {#examples}

![MulmoOffice with no documents yet: five example cards for minutes, a report, an estimate, a summary table and a presentation](../images/v15.29.0-office-examples-en.png)

1. Open **Documents** and press the card closest to what you want. Once you have documents, the examples are a row of names instead.
2. The chat opens with the request written in the message box. Change it as you like and press **Send**.
3. The agent asks for what it needs, such as dates or who it is for. Answer, and the result appears.

For anything else, just write it in the chat.

```
Write one page for new employees on how to claim expenses.
```

## Start from a file you have {#files}

**Drop** a file on the chat. In a new chat with nothing written yet, you can also press **Choose a file**. Buttons appear with what can be done with that kind of file.

| What you drop | The buttons |
|---|---|
| A spreadsheet (`.xlsx`, `.csv` and others) | Make a chart, Summarise the figures, Tidy the table |
| A document (`.docx`, `.pdf` and others) | Summarise, Turn into a report, List the action items |
| Slides (`.pptx` and others) | Summarise the slides, Rework as a new deck |
| A picture (`.png`, `.jpg` and others) | Describe it, Turn into a table |

- A button writes the request into the message box. **Nothing goes to the agent before you send it.**
- A copy is used. Your original stays as it is.
- With [LibreOffice](https://www.libreoffice.org/) installed, slides are made into a PDF, which the agent can read slide by slide.

## Changing it {#edit}

Look at the result and ask in the chat.

```
Move the decisions to the top. Put the names of the people in charge in bold.
```

What you made is listed under **Documents**. Open it later and go on in the same conversation. After about half a day without use, or when
the conversation has grown long, a new one starts, with a summary of the last one.

With several open, their names are tabs at the top.

## Back to an earlier version {#versions}

![The versions of a document, each with its number, whether you or the agent changed it, and a Restore button](../images/office-versions.png)

Press the **clock** in the list of documents to see the versions so far. **Restore** brings that one back. It is added as the newest version, so
the one you had before stays as well. The newest 20 versions are kept.

The **bin** takes a document off the list. Its file stays in the workspace, but its saved versions are deleted.

## Making a list {#collections}

For things of the same shape that keep coming, such as customers or tasks, a **collection** fits better. Start from one of its cards (customers,
tasks, expenses, inquiries) and change the fields.

```
Add this: Tanaka at company A asked for an estimate and needs an answer this week.
```

When others should use it too, it can become a [shared app](shared-apps.html).

## When stuck {#troubleshooting}

| What you see | What to do |
|---|---|
| "The session is asking for your confirmation" | It wants a permission. Answer in the terminal window shown there |
| "Too many conversations are open" | Switch to MulmoTerminal with the name at the top left, and close a cell you do not need |
| No PDF was made of the slides | You can go on without. To have them read better, install LibreOffice |
| You want the file itself | It is in the [workspace](glossary.html#workspace) (the folder you started MulmoTerminal in, unless you named another). Ask "Where did you save it?" |
| You want the terminals back | Press the name at the top left |

## More {#more}

- [MulmoOffice in detail](features.html) (the row "MulmoOffice")
- [Spreadsheets](spreadsheet.html)
- [Shared apps](shared-apps.html)

# Guide pages for large features that had none (#4370)

Some large features are described only in a dated release page and in reference tables, so nobody can be sent to
one page that shows how to use them.

## Pages

Each in English and Japanese, one page per feature:

1. `overview.md`: working from the Overview alone. In a pull request of its own.
2. `automations.md`: things that run at set times.
3. `agent-files.md`: finding and opening what an agent made.
4. `insights.md`: a repository's state and its bottleneck report. The text moves out of `github.md`, which keeps the
   anchors that release pages link to.
5. `office.md`: MulmoOffice.

## Rules for them

- Written for somebody who has not used the feature: what it is for, how to start, what they will see, what to do when it
  does not work. The reference stays where it is and is linked, not repeated.
- Screens come from a scratch server with made-up projects, so no real folder or repository appears.
- The guide index lists each page.

## Checked by

- `test/docs`: the menu, the numbering and the links of the release pages.
- Every link and anchor of the new pages resolves, and both languages have the same anchors.
- A reviewer that did not write them compares each statement with the code.

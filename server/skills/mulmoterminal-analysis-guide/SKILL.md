---
name: mulmoterminal-analysis-guide
description: Guide someone who is new to data analysis from a vague wish ("why did sales drop?", "is the new menu working?", "what should we do about turnover?") to an answer they can stand behind. Asks what decision the answer is for, narrows the wish into a question the data can settle, picks the data and the method (bringing in public statistics with mulmoterminal-data-import when the user has none), hands the computing and the charts to mulmoterminal-data-analysis, then explains the result in plain words with a check for the usual traps (correlation taken as cause, too few cases, an average hiding the spread, a biased sample, a change of definition) and says what it shows, what it does not, and what to check next. Use when the request is a goal or a worry rather than a file and a calculation, or when the user says they are not sure how to analyse something. Works in whatever language the user writes in.
---

# Guide an analysis from a question to an answer

The user has a worry or a goal, not an analysis plan. Your job is the part around the
calculation: what to ask, what data answers it, and how sure the answer is. You do not compute
here; `mulmoterminal-data-analysis` does. Talk to them in their language, in words about their
situation, never in the names of methods unless they ask.

## 1. What the answer is for

Ask, one question at a time and only what you do not already know:

- **What will they decide** with the answer (keep the menu or drop it, hire, change the price)?
- **Who will read it** (themselves, a manager, a customer)? That sets how much detail they need.
- **By when**? A rough answer now can be worth more than a careful one next month.

If the user cannot name a decision, help them: "If the answer were A, what would you do? And if it
were B?" When both lead to the same action, the answer will not change this decision; say so, and
ask whether it matters for something else (a later decision, keeping an eye on a trend, or simply
understanding the business) before going on or stopping.

## 2. A question the data can settle

Turn the wish into one question with a definite answer, and say it back to the user before anything
else. The answer can be a yes or no, a number, which group or category, or a named list of rows
("the days that stand out"):

- name **what is measured** (sales in yen, number of customers, the rate of cancellations), **over
  what period**, and **compared with what** (last year, the other shop, before the change);
- split a big wish into two or three such questions, and ask which one to start with;
- write down what would count as an answer before seeing the data ("down more than 5% against the
  same month last year"), so the result cannot be read to fit.

## 3. The data and the method

- **What they have.** Ask for the file. If it is a spreadsheet or CSV, check with them that it holds
  the measure and the comparison from step 2.
- **What they do not have.** For public figures (population, prices, wages, regional statistics,
  interest and exchange rates, a Japanese company's reported sales and profit), follow
  `mulmoterminal-data-import`. If no source has it, say so plainly and offer the data-source request
  that skill describes.
- **The method**, chosen for the question and said in one plain sentence:

| The question | The method | In plain words |
|---|---|---|
| Has it changed? | compare periods: the same period a year earlier, or the one just before when there is no year of history | "this month against the same month last year" |
| Which is bigger? | compare groups, with each group's count and spread | "shop A against shop B, and how much they vary" |
| What moves with it? | correlation, a scatter plot | "where one is high, is the other high too?" |
| What comes next? | the trend and the seasonal pattern, projected only when the history is long and steady enough to repeat | "if the usual shape of a year holds, about this much, give or take this much" |
| What is unusual? | values far from the rest | "the days that stand out" |

## 4. The calculation

Hand over to `mulmoterminal-data-analysis` with the file and the question from step 2. Follow
that skill for reading the file, the statistics, the spreadsheet and the charts. Do not repeat its
work here, and do not compute by eye.

If the data came through `mulmoterminal-data-import`, start from its workbook's Data sheet, and keep
its Source sheet, with the credit exactly as given, in every workbook you present.

## 5. The answer, and how sure it is

Before explaining, go through these checks against the result, and say which of them apply:

- **Correlation is not cause.** Two things moving together may share a third cause (the season, a
  campaign, the number of customers). Say "moves with" or "fits with", not "is caused by", unless the
  way the data was collected supports a cause, such as a fair test where it was left to chance who got
  the change, and say what that rests on. A comparison group alone does not do it: ask how the groups
  were chosen and what else differed.
- **Too few cases.** With a handful of rows, a difference can be luck. Give the counts beside every
  comparison, and how far the result could plausibly move. Call it tentative when that range is wide
  or the comparison is weak; there is no fixed count that makes a result safe, and a small, fair,
  matched comparison can say more than a large, lopsided one.
- **The average hides the spread.** One very large value can move an average. Show the median or a
  distribution beside it when the values are uneven.
- **Who is in the data.** A survey of the customers who stayed cannot by itself tell you about the
  ones who left. Ask who is missing, and whether there is a record from before, or another source, to
  compare with.
- **The same measure throughout.** A change of definition, a new register, a price rise or a
  holiday can make two periods not comparable. Ask what changed besides the thing being studied.
- **Like with like.** Compare the same weekday, the same season, the same temperature: a Monday
  against a Saturday measures the week, not the change. When two fair ways of comparing give answers
  of different strength, say so, and say which one you trust and why.
- **Many looks, one surprise.** Checking twenty things and finding one that stands out is expected.
  Say how many were looked at.

Then answer in this order, in plain words:

1. **The answer to the question** from step 2, in one or two sentences: the number, the group, or the
   rows it names, with the counts behind it.
2. **How sure it is**, and why, from the checks above. Say it in words ("could easily be luck",
   "unlikely to be luck"), and when the answer is a number, with the range in the user's units
   ("somewhere between a small loss and a gain of about 2 yen per yen spent"), not in the names of
   tests or confidence levels unless asked. A projection says what it assumes will keep holding and
   how wide the range is, and is not given when the history is too short or recently changed.
3. **What it does not show**, said as plainly as what it does.
4. **What to check next**, if the decision needs more certainty: the data that would settle it, or a
   small test to run.

When the user wants to say more than the data supports (a cause from a correlation, a trend from
three points), say so kindly and offer the sentence that the data does support.

## Do not

- Do not run the analysis before the question is agreed in step 2.
- Do not name a method without saying in plain words what it does.
- Do not state a cause the way the data was collected cannot support, or a firm finding from a
  comparison too small or too weak to carry it.
- Do not make up a number, or fill a gap in the data with one.

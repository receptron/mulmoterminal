---
name: mulmoterminal-data-import
description: Find and bring in public statistics the user does not have as a file — first Japan's official government statistics (e-Stat), such as population, prices (CPI), employment, household spending, industry and regional figures — and show them in MulmoTerminal's Canvas as a spreadsheet and charts with the source credited. Searches with the importData tool, lets the user pick the table, fetches it as a CSV, then hands further analysis to mulmoterminal-data-analysis. When the data is not available, offers a data-source request. Use when the user asks for statistics or open data they do not already have ("I want Tokyo's population by year", "get the consumer price index", "人口推計のデータが欲しい"). Works in whatever language the user writes in.
---

# Bring in public statistics

The user wants numbers they do not have. You find the table, let them choose it, fetch it, and
show it with its source. Talk to them in their language, about their question, not about this
procedure.

## What you need

- `importData` (the **External accounts** tools). In a project directory it exists only when that
  group was switched on before the session started. If you do not have it, use `mulmoterminal app
  call importData` as the `mulmoterminal-app` skill describes; if that is not available either, say
  so and stop.
- `presentSpreadsheet` and `presentChart` (the **Canvas** tools), with the same rule.

## 1. Pin down what they want

Work out four things from the request: the subject (population, prices, wages), the area (Japan as
a whole, a prefecture), the period, and how fine (by year, by month, by age). Ask at most one
question, and only when the answer changes which table you look for.

## 2. Search, and let them choose

Call `importData` with `action: "search"`, `source: "estat"`, and a `query` in Japanese, since
e-Stat's titles are Japanese (人口推計, 消費者物価指数, 労働力調査, 家計調査). Add `surveyYears` when
the period matters. If the first words find nothing useful, try one or two others: the official
name of the survey, or the subject and the area (人口 都道府県).

Show the user the few tables that fit, numbered, each with its title, survey, agency and survey
date, and say in a line how they differ. Ask which one to fetch. **Never fetch a table the user did
not choose.**

If the answer says no key is set, tell the user exactly what it says: where in Settings to save
one, and that the key is free. Then stop.

## 3. Fetch and show

Call `importData` with `action: "fetch"` and the chosen `tableId`. The reply gives the file's
path, the line to pass to `presentSpreadsheet`, the columns, what the symbols in the value column
mean, and the credit.

Present one workbook with `presentSpreadsheet`:

- a sheet **Data**, loaded with the `csv` the reply gives;
- a sheet **Source**, with the table's title, the survey, the agency, the table id, when it was
  fetched, what each symbol in the value column means, and the credit line exactly as given.
  e-Stat's terms require the credit wherever its data is shown, so it is not optional.

The data is long: one row per combination of the table's categories, with the value last. A value
that is a symbol (`-`, `X`, `…`) is text, not a number: count them and say what they mean.

Then draw the chart the question asks for with `presentChart`, from the sheet (`source`), following
the chart rules in `mulmoterminal-data-analysis`. A value per area or category over time is one
line per group with `groupBy` on that column.

If the reply says only part of the table was taken, tell the user, and offer to look for a narrower
table (one area, a shorter period).

## 4. Hand over the analysis

For anything past showing the table and a first chart (growth rates, comparisons, a correlation
with the user's own data), follow `mulmoterminal-data-analysis`, starting from the Data sheet. Keep
the Source sheet in any workbook you present again.

## 5. When the data is not there

Say plainly that you did not find it, and what you searched for. Then offer to ask for it: a
data-source request on MulmoTerminal's issue tracker, at
`https://github.com/receptron/mulmoterminal/issues/new?template=data_source_request.yml`. Fill in
what you can (the data, who publishes it, what it is for) and show the user before anything is
sent; file it only when they say yes, or give them the link.

## Do not

- Do not make up a number, or fill a gap in the table with one.
- Do not drop the credit or the Source sheet.
- Do not fetch a table the user did not choose.
- Do not put the key anywhere: it is never in a reply, and you never need it.

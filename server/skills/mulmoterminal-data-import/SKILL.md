---
name: mulmoterminal-data-import
description: Find and bring in public data the user does not have as a file — Japan's official government statistics (e-Stat), such as population, prices (CPI), employment, household spending, industry and regional figures, Japanese companies' annual securities reports (EDINET), such as sales, profit and assets over five years, a Japanese company's public record in gBizINFO, such as subsidies and government contracts won, patents, certifications and workplace figures, any Japanese corporation's registered name, address and history of changes, closures and mergers from the National Tax Agency's corporate numbers, and the Bank of Japan's time series, such as interest rates, exchange rates, money stock, corporate goods prices and the TANKAN survey, and FRED's US and international economic time series, such as GDP, unemployment, US consumer prices and Treasury yields, and US-listed companies' annual figures from SEC EDGAR, such as revenue, net income, assets, cash flow and EPS by fiscal year — and show them in MulmoTerminal's Canvas as a spreadsheet and charts with the source credited. Searches with the importData tool, lets the user pick the table or report, fetches it as a CSV, then hands further analysis to mulmoterminal-data-analysis. When the data is not available, offers a data-source request. Use when the user asks for statistics, open data or a company's reported figures they do not already have ("I want Tokyo's population by year", "get the consumer price index", "トヨタの売上の推移", "この会社が受けた補助金", "この会社の法人番号と登記の住所", "この会社はいつ合併で閉鎖された？", "ドル円の推移", "米国の失業率", "Apple's revenue over ten years", "人口推計のデータが欲しい"). Works in whatever language the user writes in.
---

# Bring in public data

The user wants numbers they do not have. You find the table or report, let them choose it, fetch
it, and show it with its source. Talk to them in their language, about their question, not about this
procedure.

## What you need

- `importData` (the **External accounts** tools). In a project directory it exists only when that
  group was switched on before the session started. If you do not have it, use `mulmoterminal app
  call importData` as the `mulmoterminal-app` skill describes; if that is not available either, say
  so and stop.
- `presentSpreadsheet` and `presentChart` (the **Canvas** tools), with the same rule.

## 1. Pin down what they want

Decide the source first:

- **e-Stat** for statistics about the country, a region or an industry. Work out four things: the
  subject (population, prices, wages), the area (Japan as a whole, a prefecture), the period, and
  how fine (by year, by month, by age).
- **EDINET** for one Japanese company's own figures (sales, profit, assets, employees) as its annual
  report states them. Work out the company and the fiscal years.
- **gBizINFO** (`gbiz`) for what the government knows about one Japanese company: its registered
  facts, subsidies granted, government contracts won, patents and trademarks, certifications,
  commendations and workplace figures (average age, share of women), and key figures from its annual
  report. It covers unlisted companies too. Work out the company, by name or 13-digit corporate number.
- **Corporate numbers** (`houjin`, the National Tax Agency) for any Japanese corporation's
  registered facts: its corporate number, name and its reading, address, kind (株式会社, 合同会社…),
  and every change since 2015 — renames, moves, a registration closed by liquidation or merger, and
  the corporation that took it over. Every corporation is there, including ones gBizINFO has little
  on. Work out the corporation, by name or number.
- **The Bank of Japan** (`boj`) for money and finance over time: interest rates, exchange rates,
  money stock, loans and deposits, corporate goods and services prices, the TANKAN survey, flow of
  funds, the balance of payments. Consumer prices are e-Stat's, not the Bank's. Work out the
  measure, how often (daily, monthly, quarterly) and the years.
- **FRED** (`fred`) for the United States and other countries over time: GDP, unemployment, US
  consumer prices, Treasury yields, the federal funds rate, and international series. Work out the
  measure, the country, and the years.
- **SEC EDGAR** (`sec`) for a company that files with the US SEC — US-listed companies, and foreign
  ones listed in the US — and its annual figures: revenue, operating and net income, assets,
  liabilities, equity, cash, operating cash flow, EPS and every other item its filings tag. Work out
  the company and the fiscal years. A Japanese company listed only in Japan is EDINET's.

Ask at most one question, and only when the answer changes what you look for.

## 2. Search, and let them choose

### e-Stat

Call `importData` with `action: "search"`, `source: "estat"`, and a `query` in Japanese, since
e-Stat's titles are Japanese (人口推計, 消費者物価指数, 労働力調査, 家計調査). Add `surveyYears` when
the period matters. If the first words find nothing useful, try one or two others: the official
name of the survey, or the subject and the area (人口 都道府県).

Show the user the few tables that fit, numbered, each with its title, survey, agency and survey
date, and say in a line how they differ. Ask which one to fetch. **Never fetch a table the user did
not choose.**

### EDINET

Call `importData` with `action: "search"`, `source: "edinet"`, and the company as `query`: its
name, its four-digit stock code, or its EDINET code (E02144). Add `surveyYears` for particular
fiscal years: the year a fiscal year ends in (2024), or up to three (2022-2024). Without it, the
latest report is found. Tell the user the search can take a minute per year: EDINET is asked about
one day at a time, with a pause between requests.

- If several companies match, show them and ask which one; then search again with its EDINET code.
- Otherwise the reply lists the company's annual reports, each with its document id, description,
  period, filing date, and whether it has the CSV this needs. Show them and ask which to fetch.
  **Never fetch a report the user did not choose.** One report already holds five years of key
  figures, so for a trend over time the latest report is usually enough.
- A report marked "no CSV" cannot be fetched (older reports have none); say so.

### gBizINFO

1. Call `importData` with `action: "search"`, `source: "gbiz"` and part of the company's name
   (`トヨタ自動車`; 株式会社 can be left out) or its 13-digit corporate number. The reply lists
   corporate number, name, head office, status and last update; a common name fits many companies,
   so add more of the name if the list is cut.
2. Show the user the companies that fit and ask which one, by head office when the names are alike.
   **Never fetch a company the user did not choose.** A fetch takes the corporate number as
   `tableId` and asks gBizINFO eight times, a second apart.

### Corporate numbers

1. Call `importData` with `action: "search"`, `source: "houjin"` and part of the name
   (`トヨタ自動車`; 株式会社 can be left out) or the 13-digit corporate number. The name is matched
   anywhere in it and loosely (old and new forms of a kanji). The reply lists corporate number,
   name, address, kind and, for a closed registration, when and why; it says how many fit when it
   lists only the first thirty.
2. Show the user the corporations and ask which, by address when the names are alike. **Never
   fetch one the user did not choose.** Up to ten corporate numbers can be fetched together, joined
   with commas.

### The Bank of Japan

The Bank's series live in about fifty databases, and a search looks inside one. No key is needed.

1. If you do not know the database, call `importData` with `action: "search"`, `source: "boj"`
   and words in Japanese (`為替`, `マネー`, `物価`, `短観`). The reply lists the databases those
   words name, or all of them; pick the one that fits (FM08 for exchange rates, MD02 for money stock,
   PR01 for corporate goods prices, CO for TANKAN).
2. Search again with the database code first and then words from the series name:
   `FM08 ドル 円`, `CO 業況 全規模 全産業 実績`. The reply lists series, each with an id like
   `FM08'FXERD01`, its unit, frequency and period, and how many more fit; add words to narrow.
   TANKAN (CO) holds over a hundred thousand series, so be specific there.
3. Show the user the series that fit and ask which to fetch. **Never fetch a series the user did not
   choose.** Several series of one database can be fetched together, their codes joined with
   commas after one database code: `FM08'FXERD01,FXERD04`. Series of the same frequency come back
   faster: the Bank takes those in one request, and others one series at a time.

### FRED

1. Call `importData` with `action: "search"`, `source: "fred"` and words **in English**
   (`unemployment rate`, `10-year treasury`, `japan gdp`), translating the user's words yourself.
   The reply lists the most popular series that fit: id, title, units, frequency, seasonal
   adjustment, period and last update.
2. Show the user the series and ask which to fetch. **Never fetch a series the user did not
   choose.** Point out a seasonally adjusted (SA) and an unadjusted (NSA) version of the same measure
   when both are listed. Up to ten ids can be fetched together, joined with commas: `UNRATE,CPIAUCSL`.
3. A series marked "third-party copyright" belongs to whoever FRED took it from; FRED's terms ask for
   that owner's permission before using it beyond personal use. Say so before fetching it.

### SEC EDGAR

1. Call `importData` with `action: "search"`, `source: "sec"` and the company as `query`: its
   name (`apple`), its ticker (`AAPL`) or its CIK. The reply lists the companies that fit: CIK,
   tickers and name.
2. Show the user the companies and ask which one. **Never fetch a company the user did not choose.**
   Fetch with its CIK as `tableId`, and `surveyYears` (2024, or 2015-2024) for the fiscal years
   ending in those years.

If the answer says no key is set (e-Stat, EDINET, gBizINFO, corporate numbers and FRED need one), tell the user exactly what it
says: where in Settings to save one, and that the key is free. Then stop. A corporate-number
application ID takes two weeks to a month to arrive after applying, so say that too. SEC EDGAR needs no key but
asks for a contact: if the answer says no contact is set, tell the user it wants their own email
address in Settings, sent to the SEC with each request, as the SEC's access policy asks. Never make one
up or use an example address.

## 3. Fetch and show

Call `importData` with `action: "fetch"` and the chosen `tableId` (for EDINET, the document id
goes in `tableId`). The reply gives the file's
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

### What an EDINET fetch gives

Two files. The one to show holds the report's key figures (主要な経営指標等の推移): one row per item
and scope (連結 for the group, 個別 for the company alone), one column per year with the latest
first (当期, 前期, 2期前, ...). The other holds every item in the report, for anything the key
figures leave out; use it only when asked.

- Put the key figures on the **Data** sheet, and on the **Source** sheet the document id, the
  company, when it was fetched, and both credit lines exactly as given: the source and licence
  line, and the line saying the key-figures table was taken out of the report and rearranged
  (EDINET's licence asks for both).
- Amounts are in the unit the 単位 column gives, usually yen; say so, or convert to a larger unit on
  a sheet of your own and say what you did. A value of `-` is an explicit zero.
- Do not mix 連結 and 個別 rows in one chart without saying which is which.

### What a gBizINFO fetch gives

The first file is an overview (区分, 項目, 値): the registered facts and the workplace figures. Each
other part that holds anything is saved beside it, and the reply names each file: `finance` (回次,
項目, 値, 単位, the key figures of each period its annual report gives), `shareholders`, `subsidy`,
`procurement`, `patent`, `certification`, `commendation`. A missing file means gBizINFO has
nothing of that kind for the company, not that it has none; say so if the user asks.

- Each list ends with 出典元, the ministry or system the entry came from: keep it.
- On the **Source** sheet put the company, its corporate number, when it was fetched, and the credit
  line exactly as given. It says the data was rearranged, which its terms ask for.
- An amount column is in yen unless 単位 says otherwise; a subsidy amount can be written as text.
- If the reply says some parts could not be read, tell the user which, and offer to fetch again.

### What a corporate-number fetch gives

One table, a row per published record: the current one (最新) and every earlier one (過去), each
with what changed (処理区分) and when (変更年月日). Codes are given as names: 法人種別 (株式会社,
合同会社, 地方公共団体…), 閉鎖の事由 (清算の結了等, 合併による解散等…). 承継先法人番号 is the
corporation that took over one closed by merger. 検索対象除外 marks one the agency hides from its own
site's default search because its registered address no longer exists.

- On the **Source** sheet put the corporate numbers, when they were fetched, the agency's data date
  from the reply, and the credit line exactly as given: the agency's terms ask for it wherever the
  data is shown.
- If the reply says no record came back for a number, say so: it may be wrong, or deleted.

### What a Bank of Japan fetch gives

One long table: one row per series and period (系列コード, 系列名, 単位, 時点, 値), the whole history
unless `surveyYears` (2024, or 2015-2024) is passed with the fetch. Periods read 2026-11-02 (daily),
2026-11 (monthly), 2026Q1, FY2025 (the fiscal year from April).

- A blank 値 is a missing value. A daily series lists every calendar day, so weekends and holidays
  are blank: leave them out of a chart, or use the monthly series if there is one.
- On the **Source** sheet put the series ids and names, when they were fetched, and the Bank's
  credit line exactly as given; its terms ask for it wherever the data is shown.
- Several series in one chart: one line per series with `groupBy` on 系列名, and only when they
  share a unit.

### What a FRED fetch gives

One long table: one row per series and date (series_id, title, units, date, value), the whole history
unless `surveyYears` (2024, or 2015-2024) is passed with the fetch. A monthly, quarterly or annual
date is the first day of its period: 2024-01-01 is January 2024 in a monthly series and the year 2024 in
an annual one. A weekly date is the day its week ends, as the frequency says (Weekly, Ending Saturday).
A blank value is missing.

- On the **Source** sheet put the series ids and titles, when they were fetched, and the notice line
  exactly as given (FRED's terms ask for it, with the link), plus any copyright note.
- Several series in one chart only when they share units; otherwise one chart each.

### What an SEC EDGAR fetch gives

Two tables, from the company's annual reports (10-K, 20-F, 40-F, with amendments replacing what they
correct):

- the **key figures** (metric, period_end, value, unit, concept, form, filed): revenue, operating
  income, net income, total assets, total liabilities, stockholders' equity, cash, operating cash
  flow and diluted EPS, one row per fiscal year end. A company changes XBRL tags over the years, so
  each metric takes the first of several tags that has a value; the concept column says which. A year
  with none of them has no row.
- **facts**: every annual item the filings tag, with its label, unit and period. Use it for anything
  the key figures do not have (R&D, shares outstanding, segment totals).

period_end is the fiscal year end, not a calendar year: Apple's year ends in late September. Values
are in the unit given (USD, USD/shares, shares) and are not scaled.

- On the **Source** sheet put the company and CIK, when it was fetched, and the credit line exactly as
  given.
- Plot a metric's values by period_end, one metric per chart unless they share a unit.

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

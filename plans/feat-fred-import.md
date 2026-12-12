# FRED の経済時系列を取り込む（#4002）

#3984 の一部。`importData` の取り込み元に FRED（米セントルイス連銀の Federal Reserve Economic Data）を足す。

## API（2026-12-12 に公式文書で確認）

- 基底 `https://api.stlouisfed.org/fred`、GET、`file_type=json`。キーは `api_key`（32 文字の小文字英数字）で、
  URL の問い合わせに載る。発行は `https://fredaccount.stlouisfed.org/apikeys`（アカウントが要る、無料）。
- 検索 `series/search?search_text=…&order_by=popularity&limit=…`（limit は 1〜1000）。応答は
  `{ count, seriess: [{ id, title, units, frequency, seasonal_adjustment, observation_start, observation_end, last_updated, notes }] }`。
- 系列の情報 `series?series_id=…` は `{ seriess: [同上] }`。観測値 `series/observations?series_id=…&observation_start=…&observation_end=…`
  は `{ observations: [{ date, value }] }` で、値は文字列、欠損は `.`。観測値には名前も単位も無いので、系列の情報を別に取る。
- 誤りは HTTP 400 と `{ "error_code": 400, "error_message": "…" }`（キー無し・未登録のキーで確かめた）。

## 利用規約（`https://fred.stlouisfed.org/docs/api/terms_of_use.html`）

- 使う側に "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis."
  と、規約へのリンクを見せる。結果の文面に添え、スキルで Source シートに残させる。
- 注記に "Copyright" とある系列は第三者のもので、私的利用を超えるなら持ち主の許可が要る。検索の一覧と取得結果で印を付ける。
- 回数の上限の数字は書かれていない。他の提供元と同じく 1 秒あける。

## 設計

- 取り込み元 `fred`、`DATA_SOURCES` に足す（環境変数 `FRED_API_KEY`）。設定画面の名前は 5 言語。
- **search**: 英語の言葉で人気順に 20 件。`ID | 名前 | 単位 | 頻度 | 季節調整 | 期間 | 更新日`、著作権のある系列には印。
- **fetch**: `tableId` は系列 ID、カンマで最大 10 本（大文字にそろえ、重複は一つに）。系列ごとに情報と観測値を順に取る。
  `surveyYears`（2024 か 2015-2024）は `observation_start` / `observation_end` に渡す。一本でも失敗したら全体を失敗にする
  （ID の打ち間違いを黙って落とさないため）。
- 表は縦長: `series_id, title, units, date, value`。欠損は空欄。
- 年の読み方（`parseYears`）は日本銀行と共有するので、`bojParse.ts` から `years.ts` へ移す（中身は変えない）。
- キーは URL に載るので、すべての失敗を `keyRedaction` に通す。`keyRedaction.ts` の冒頭の説明は「キーは URL に載る」と言い切っているが、
  gBizINFO はヘッダで送るので、どちらでも通すと書き直す。
- 上限は 1 要求 32 MB / 60 秒。保存先 `data/fred/<ID>-<時刻>.csv`（複数なら `fileStem` が縮める）。

## 範囲外

- 単位変換（`units=pch` など）や頻度の集約、ALFRED の過去版。分析は取得後の表で行う。
- 実際の API での確認は、利用者のキーが設定されてから行う。

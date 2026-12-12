# EDINET から決算の数字を取り込む（#3991）

#3984 の 2 つ目のデータ源。`importData` に `source: "edinet"` を足し、有価証券報告書の
XBRL から変換された CSV を、主要な経営指標の表として取り込む。

## 確かめた仕様（2026-12-12）

- EDINET API 仕様書 Version 2（2026 年 6 月版）。書類一覧 `GET /api/v2/documents.json?date=YYYY-MM-DD&type=2`、
  書類取得 `GET /api/v2/documents/{docID}?type=5`。キーは `Subscription-Key` クエリ。
- エラーは HTTP 200 のまま JSON で返る。キー不正は `{"StatusCode":401,"message":…}`（偽キーで実測）、
  一覧の失敗は `metadata.status` が 200 以外。書類取得の成功は `Content-Type: application/octet-stream`（ZIP）、
  失敗は `application/json`。
- `type=5` の ZIP の `XBRL_TO_CSV/` に、UTF-16LE・タブ区切り・CRLF・全項目 `"` くくりの CSV。列は
  要素 ID / 項目名 / コンテキスト ID / 相対年度 / 連結・個別 / 期間・時点 / ユニット ID / 単位 / 値。
  値の「-」は 0 を明示したもの（『書類閲覧操作ガイド』1 章 3-2-1）。
- EDINET コード一覧 `https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip` はキー不要、
  CP932 の CSV（2 行目が見出し）。EDINET コード・上場区分・決算日・提出者名・ヨミ・英字名・証券コード（5 桁）を持つ。
- 利用規約は PDL1.0。出典の記載が必要で、加工したときはその旨も書く。短時間の大量アクセスは禁止（429）。

## 決めたこと

- **探し方**（相談済み）: 書類一覧は日付ごとにしか引けないので、会社を一つに決めてから日付を引く。
  - 会社は EDINET コード（`E12345`）、証券コード（4 桁）、または名前（提出者名・ヨミ・英字名の部分一致）で探す。
    複数当たれば候補の会社を返し、利用者に選んでもらう（EDINET コードで探し直す）。コード一覧は 1 日だけ記憶する。
  - 年度は `surveyYears`（決算期の年、`2024` か `2022-2024`、最大 3 年）。省略時は直近の決算期。
  - 1 年分は、決算日の翌日から 3 か月半後までを**新しい日付から**引き、その会社の有価証券報告書（書類種別 120）が
    見つかった時点で止める。有報は期限の近くに出ることが多いので、数回で当たる。土日は引かない。未来の日付は引かない。
  - 呼び出しの間は 1 秒空ける。
- **取り込む形**: 主要な経営指標（要素 ID が `SummaryOfBusinessResults` で終わる行）を、項目 × 連結/個別 を行、
  相対年度を列にした表を主に、元の全項目を別ファイルに保存する。主の表が空なら全項目を主にする。値は加工しない。
- **ZIP**: `fflate` を足す（相談済み）。展開後の大きさに上限を設け、`XBRL_TO_CSV/` の `.csv` だけを読む。
- **キー**: `common/dataSources.ts` に `edinet`（`EDINET_API_KEY`）を足す。設定画面と保存場所はそのまま使える。
- **道具の一般化**: `importData` の中の e-Stat 固有の部分（検索結果の文、取得後の文、出典）を提供元ごとの
  アダプタに移す。e-Stat の文面は変えない（旧コードと並べて同じ出力になることを確かめる）。引数名
  （`tableId`, `surveyYears`）は変えず、説明を提供元ごとに書く。
- **秘匿**: キーの除去を e-Stat と共通の関数にし、EDINET のあらゆる失敗文にも通す。
- **出典**: `出典：EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）、公共データ利用規約（第1.0版）
  （https://www.digital.go.jp/resources/open_data/public_data_license_v1.0）`。主の表には、書類から項目を
  抜き出して並べ替えたことを添える。

## 確かめられないこと

EDINET のキーが手元に無いため、成功時の一覧と ZIP は仕様書の例に沿って作った試験用データで試す。偽キーでの
拒否は実際の API で確かめる。

## やらないこと

- XBRL 本体の解析（CSV 変換の無い書類は「CSV が無い」と返す）。
- 四半期・半期報告書の探索（今回は有価証券報告書のみ）。

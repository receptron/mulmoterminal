# feat(editVideo): open the whole video when clips are omitted, and from the file tree (#3840)

#3838 で、アプリが `OPENS_FILES` を宣言すると、ファイルツリーの右クリックに「Open in <アプリ>」が出るようになった。editVideo も宣言したいが、`clips` が必須で、サーバーは動画の長さを知らないので、右クリックからは呼べなかった。

## 動画全体を既定にする

- `clips` を省くと動画全体を意味する。サーバーは長さを知らないので、仮の区間 `WHOLE_VIDEO_CLIP`（0〜`MAX_TIME_S`、速度1）を置き、データに `wholeVideo: true` を付ける。
- カードは、プレーヤーが `loadedmetadata` で読んだ長さで仮の区間を置き換える（`settledWholeVideo`）。置き換えた版を viewState に保存する。取り消しの履歴も、各段の仮の区間を同じように置き換える（`mapHistory`）。取り消しで仮の区間に戻らず、読み込み中に足した文字も取り消せる。
- 置き換えるのは仮の区間だけ。読み込み中に足した文字はそのまま残り、ユーザーの区間や測り終えた区間には触らない。仮の区間（24時間）は誰にも選べないので、読み込み中に保存されたものでも、カードを描き直したときに置き換える。
- 「エージェントの版に戻す」は、測った長さの全体に戻す（`agentBaseline`）。

## 宣言

`plugins/editVideo/opensFiles.ts`：拡張子は `.mp4`・`.webm`・`.mov`、`pathArgument` は `videoPath`、`arguments` は `{}`（`clips` はもう必須ではない）。

## テスト

- `edit.spec`：`clips` を省いた呼び出し、`withWholeVideo`、`settledWholeVideo`（仮の区間だけを置き換えること、置き換えない場合の各種）。
- `execute.spec`・`editData.spec`：`wholeVideo` の付き方と読み方。
- `wholeVideo.spec`（カード）：
  - 長さで置き換えて保存すること。
  - 取り消しが測った長さから始まること。
  - 読み込み中に足した文字が残ること。
  - 保存済みの編集には触らないこと。
  - 「エージェントの版に戻す」が測った長さに戻ること。
- `opensFiles.spec`：宣言が判定を通ること。`apps-call.spec` では `/api/apps` に宣言が載ること。
- 実際のアプリで、7.5秒の動画を右クリックして開くと、区間が `0:00.0 to 0:07.5` になること。

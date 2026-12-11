// 設定の「データの取り込み」（#3985）。主バンドルを行数の上限に収めるため言語ごとに分け、各バンドルが `settings` に展開する。
export const dataSourcesJa = {
  dataSources: {
    intro:
      "分析のためにエージェントが取り込む外部データの API キーです。キーはこのマシンに保存され、二度と表示されません。このキーを使った取得は今後の版で加わります。今のうちに保存しておけます。",
    sources: { estat: "e-Stat（政府統計の総合窓口）" },
    origin: { env: "環境変数 {env} で設定済み", settings: "ここで保存済み", none: "未設定", unknown: "状態を読めませんでした" },
    getKey: "キーを取得する",
    keyLabel: "{name} の API キー",
    placeholder: "キーを貼り付け",
    placeholderReplace: "置き換えるには新しいキーを貼り付け",
    save: "保存",
    retry: "もう一度読む",
    remove: "削除",
    confirmRemove: "{name} の保存済みのキーを削除しますか？",
    envWins: "サーバーの環境変数に {env} があるため、ここで保存したキーより優先されます。",
    storage:
      "キーは config.json とは別の ~/.mulmoterminal/data-source-keys.json に、あなたのアカウントだけが読める形で保存されます。Windows ではこの保護が効きません。",
  },
};

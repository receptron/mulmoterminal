export const launchMcpGroupsJa = {
  mcpGroupsTitle: "このフォルダで使う GUI ツール",
  mcpGroupsOrder: "上ほど影響が小さい",
  mcpGroupsAll: "すべて自動で使えます（{groups}）。ワークスペースではフォルダごとの登録は要りません。",
  mcpGroupAlwaysOn: "常にオン",
  mcpGroupBrep: "3D ソリッド（presentBrep）も許可",
  mcpGroupBrepHint: "エージェントが書いた JavaScript を MulmoTerminal のサーバー内で隔離せずに実行します。信頼できるフォルダだけで。",
  mcpGroupBrepIncluded:
    "オンにすると 3D ソリッド（presentBrep）も使えます。エージェントが書いた JavaScript を MulmoTerminal のサーバー内で隔離せずに実行するので、信頼できるフォルダだけで。",
  mcpGroups: {
    render: { title: "表示", hint: "グラフ・表・文書・3D モデルなどをキャンバスに表示します。" },
    data: { title: "ワークスペースのデータ", hint: "コレクションや帳簿を読み書きし、共有アプリを公開します。データを管理するフォルダで。" },
    media: { title: "画像・動画・音声の生成", hint: "有料の生成 API を呼ぶことがあり、できたファイルを保存します。作品を作るフォルダで。" },
    external: { title: "外部サービス", hint: "Google、X、公的統計など、外部のアカウントや API に届きます。それを使うフォルダだけで。" },
    plugins: { title: "追加したプラグイン", hint: "自分で入れたプラグインのツールです。何をするかはプラグイン次第。それを使うフォルダだけで。" },
  },
};

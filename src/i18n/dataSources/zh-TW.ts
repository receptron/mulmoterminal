// 設定中的「資料來源」區段（#3985）。為使主語言包不超過檔案行數上限而按語言拆分，各語言包展開到 `settings` 中。
export const dataSourcesZhTW = {
  dataSources: {
    intro: "代理在分析時將匯入的外部資料的 API 金鑰。金鑰儲存在本機，不會再次顯示。使用此金鑰取得資料的功能將在之後的版本加入，現在可以先儲存。",
    sources: { estat: "e-Stat（日本政府統計）" },
    origin: { env: "已由環境變數 {env} 設定", settings: "已儲存在此處", none: "未設定", unknown: "狀態未知" },
    getKey: "取得金鑰",
    keyLabel: "{name} 的 API 金鑰",
    placeholder: "貼上金鑰",
    placeholderReplace: "貼上新金鑰以取代",
    save: "儲存",
    retry: "重試",
    remove: "刪除",
    confirmRemove: "刪除 {name} 已儲存的金鑰？",
    envWins: "伺服器環境中已設定 {env}，因此優先於此處儲存的金鑰。",
    storage: "金鑰儲存在 config.json 之外的 ~/.mulmoterminal/data-source-keys.json 中，僅你的帳號可讀。在 Windows 上此保護不會生效。",
  },
};

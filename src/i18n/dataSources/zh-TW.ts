// 設定中的「資料來源」區段（#3985）。為使主語言包不超過檔案行數上限而按語言拆分，各語言包展開到 `settings` 中。
export const dataSourcesZhTW = {
  dataSources: {
    intro: "代理在分析時匯入的外部資料的 API 金鑰：代理檢索資料來源，把你選定的表以 CSV 取回，並附上出處以試算表顯示。金鑰儲存在本機，不會再次顯示。",
    sources: {
      estat: "e-Stat（日本政府統計）",
      edinet: "EDINET（日本企業的有價證券報告書）",
      gbiz: "gBizINFO（日本法人的補助金、採購、專利等資訊）",
      fred: "FRED（美國經濟時間序列）",
    },
    origin: { env: "已由環境變數 {env} 設定", settings: "已儲存在此處", none: "未設定", unknown: "狀態未知" },
    getKey: "取得金鑰",
    keyLabel: "{name} 的 API 金鑰",
    placeholder: "貼上金鑰",
    placeholderReplace: "貼上新金鑰以取代",
    save: "儲存",
    retry: "重試",
    askSkill: "尋找資料",
    askSkillHint: "啟動一個代理：詢問你需要什麼資料，檢索資料來源，並以試算表顯示你選定的表。選定表之前不會取得任何資料。",
    remove: "刪除",
    confirmRemove: "刪除 {name} 已儲存的金鑰？",
    envWins: "伺服器環境中已設定 {env}，因此優先於此處儲存的金鑰。",
    storage: "金鑰儲存在 config.json 之外的 ~/.mulmoterminal/data-source-keys.json 中，僅你的帳號可讀。在 Windows 上此保護不會生效。",
  },
};

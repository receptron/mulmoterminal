export const missingDirZhTW = {
  question: "{path} 不存在。要建立嗎？",
  create: "建立並開啟",
  createGit: "建立、git init 並開啟",
  refuse: "取消",
  remember: "以後不再詢問，照此處理（可在設定中變更）",
  notice: {
    ask: "此資料夾不存在。按啟動按鈕可選擇是否建立。",
    create: "此資料夾不存在。啟動時會建立。",
    "create-git": "此資料夾不存在。啟動時會建立並執行 git init。",
    refuse: "此資料夾不存在，無法在此啟動。可在設定中改為自動建立。",
  },
  problem: {
    "not-absolute": "資料夾必須是絕對路徑，或以 ~/ 開頭。",
    mkdir: "無法建立資料夾：{detail}",
    "git-init": "資料夾已建立，但 git init 失敗：{detail}。再次啟動會直接開啟它。",
    request: "無法建立資料夾。伺服器的回應不如預期：{detail}",
  },
  setting: {
    title: "資料夾不存在時",
    hint: "在尚不存在的資料夾中啟動時，啟動表單的處理方式。",
    modes: {
      ask: "每次詢問（預設）",
      create: "建立並開啟",
      "create-git": "建立、git init 並開啟",
      refuse: "不啟動",
    },
  },
};

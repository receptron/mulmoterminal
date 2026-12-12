// 设置中的“数据来源”部分（#3985）。为使主语言包不超过文件行数上限而按语言拆分，各语言包展开到 `settings` 中。
export const dataSourcesZhCN = {
  dataSources: {
    intro: "代理在分析时导入的外部数据的 API 密钥：代理检索数据源，把你选定的表以 CSV 取回，并附上出处以电子表格显示。密钥保存在本机，不会再次显示。",
    sources: {
      estat: "e-Stat（日本政府统计）",
      edinet: "EDINET（日本企业的有价证券报告书）",
      gbiz: "gBizINFO（日本法人的补助金、采购、专利等信息）",
      fred: "FRED（美国经济时间序列）",
    },
    origin: { env: "已由环境变量 {env} 设置", settings: "已保存在此处", none: "未设置", unknown: "状态未知" },
    getKey: "获取密钥",
    keyLabel: "{name} 的 API 密钥",
    placeholder: "粘贴密钥",
    placeholderReplace: "粘贴新密钥以替换",
    save: "保存",
    retry: "重试",
    askSkill: "查找数据",
    askSkillHint: "启动一个代理：询问你需要什么数据，检索数据源，并以电子表格显示你选定的表。选定表之前不会获取任何数据。",
    remove: "删除",
    confirmRemove: "删除 {name} 已保存的密钥？",
    envWins: "服务器环境中已设置 {env}，因此优先于此处保存的密钥。",
    storage: "密钥保存在 config.json 之外的 ~/.mulmoterminal/data-source-keys.json 中，仅你的账户可读。在 Windows 上此保护不生效。",
  },
};

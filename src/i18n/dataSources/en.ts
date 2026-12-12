// Settings' Data sources section (#3985). Split out per locale so the main bundles stay under the
// file line limit; each bundle spreads its own into `settings`.
export const dataSourcesEn = {
  dataSources: {
    intro:
      "API keys for outside data an agent brings in for an analysis: it searches a source, fetches the table you pick as a CSV, and shows it as a spreadsheet with its source. A key is stored on this machine and never shown again.",
    sources: {
      estat: "e-Stat (Japanese government statistics)",
      edinet: "EDINET (Japanese companies' annual reports)",
      gbiz: "gBizINFO (Japanese companies' public records: subsidies, procurement, patents)",
      fred: "FRED (US economic time series)",
    },
    origin: { env: "Set by the environment variable {env}", settings: "Saved here", none: "Not set", unknown: "Status unknown" },
    getKey: "Get a key",
    keyLabel: "API key for {name}",
    placeholder: "Paste the key",
    placeholderReplace: "Paste a new key to replace it",
    save: "Save",
    retry: "Try again",
    askSkill: "Find data",
    askSkillHint:
      "Starts an agent that asks what data you want, searches the source, and shows the table you pick in a spreadsheet. Nothing is fetched until you choose a table.",
    remove: "Remove",
    confirmRemove: "Remove the saved key for {name}?",
    envWins: "{env} is set in the server's environment, so it is used instead of a key saved here.",
    storage:
      "Keys are kept in ~/.mulmoterminal/data-source-keys.json, apart from config.json, readable by your account only. On Windows the file is not protected that way.",
  },
};

// Settings' Data sources section (#3985). Split out per locale so the main bundles stay under the
// file line limit; each bundle spreads its own into `settings`.
export const dataSourcesEn = {
  dataSources: {
    intro:
      "API keys for outside data an agent will bring in for an analysis. A key is stored on this machine and never shown again. Fetching with it arrives in a later version; saving it now is ready for that.",
    sources: { estat: "e-Stat (Japanese government statistics)" },
    origin: { env: "Set by the environment variable {env}", settings: "Saved here", none: "Not set", unknown: "Status unknown" },
    getKey: "Get a key",
    keyLabel: "API key for {name}",
    placeholder: "Paste the key",
    placeholderReplace: "Paste a new key to replace it",
    save: "Save",
    retry: "Try again",
    remove: "Remove",
    confirmRemove: "Remove the saved key for {name}?",
    envWins: "{env} is set in the server's environment, so it is used instead of a key saved here.",
    storage:
      "Keys are kept in ~/.mulmoterminal/data-source-keys.json, apart from config.json, readable by your account only. On Windows the file is not protected that way.",
  },
};

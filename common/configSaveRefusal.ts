// Why the server did not save the global config, as a word next to its English sentence, so that the
// browser can say it in the user's language.
export const CONFIG_SAVE_REFUSALS = ["unreadable", "busy", "notWritten"] as const;
export type ConfigSaveRefusal = (typeof CONFIG_SAVE_REFUSALS)[number];

export const isConfigSaveRefusal = (value: unknown): value is ConfigSaveRefusal => CONFIG_SAVE_REFUSALS.some((refusal) => refusal === value);

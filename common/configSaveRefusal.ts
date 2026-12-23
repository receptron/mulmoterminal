// Why the server did not save the global config, as a word next to its English sentence, so that the
// browser can say it in the user's language. Each comes with one HTTP status.
export const CONFIG_SAVE_REFUSAL_STATUS = { unreadable: 409, busy: 503, notWritten: 500 } as const;
export type ConfigSaveRefusal = keyof typeof CONFIG_SAVE_REFUSAL_STATUS;

export const isConfigSaveRefusal = (code: unknown): code is ConfigSaveRefusal => typeof code === "string" && Object.hasOwn(CONFIG_SAVE_REFUSAL_STATUS, code);

/** The status of a value the route rejects before it reads the file. */
export const CONFIG_VALUE_REJECTED_STATUS = 400;

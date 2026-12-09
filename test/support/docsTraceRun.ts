// The docs-reading list chooses what ubuntu's docs-only leg runs, so only a Linux CI run needs its
// answer. Everywhere else the trace would wrap fs and parse spec sources for nothing.
export const runsDocsReadTrace = (platform: string, env: Readonly<Record<string, string | undefined>>): boolean => platform === "linux" && env.CI === "true";

export declare const GITHUB_TOKEN_ENV = "GITHUB_TOKEN";
export declare function githubTokenFrom(env: Record<string, string | undefined>): string | undefined;
export declare function privateRepositoryHint(source: unknown, error: string, tokenSent: boolean, whereToSet: string): string | null;

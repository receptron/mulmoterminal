// What every data-source read answers: a value, or the sentence explaining why there is none.
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

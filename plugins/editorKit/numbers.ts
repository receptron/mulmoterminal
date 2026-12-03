export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export const isUsableNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// How many background tasks a session's last turn left running (#3977), read off an untrusted body.
// 0 when absent: a server from before the field, or a turn that left none.
export const backgroundOf = (value: unknown): number => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0);

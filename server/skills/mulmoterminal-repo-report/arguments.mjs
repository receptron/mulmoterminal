// What the command line asks for. Pure: the clock is passed in.
import { parseArgs } from "node:util";

const DAY_MS = 86_400_000;
const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const LOGIN = /^[A-Za-z0-9_-]+(?:\[bot\])?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const OPTIONS = {
  days: { type: "string", default: "30" },
  max: { type: "string", default: "300" },
  until: { type: "string" },
  bot: { type: "string", multiple: true, default: [] },
  "no-conversations": { type: "boolean" },
};

const positive = (name, text) => {
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} must be a positive whole number, not ${text}`);
  return value;
};

/** The end of the named UTC day, or now when that is still ahead. */
function untilOf(text, now) {
  if (text === undefined) return now;
  const day = DATE.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  // Date.parse turns 30 February into 2 March.
  if (Number.isNaN(day) || !new Date(day).toISOString().startsWith(text)) throw new Error(`--until must be YYYY-MM-DD, not ${text}`);
  return Math.min(now, day + DAY_MS);
}

export function askedFor(argv, now) {
  const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  const [repo] = positionals;
  if (positionals.length !== 1 || !REPO.test(repo)) throw new Error("name one GitHub repository as owner/repo");
  const notLogin = values.bot.find((login) => !LOGIN.test(login));
  if (notLogin !== undefined) throw new Error(`--bot must be a GitHub login, not ${notLogin}`);
  const until = untilOf(values.until, now);
  const isLive = until === now;
  return {
    repo,
    until,
    isLive,
    since: until - positive("days", values.days) * DAY_MS,
    max: positive("max", values.max),
    bots: values.bot,
    conversations: !values["no-conversations"],
  };
}

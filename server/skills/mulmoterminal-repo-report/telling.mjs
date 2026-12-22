// What the lines of a file do, without comments, imports and lone brackets. Read as text from the part a diff shows, with no
// parser for each language, so a comment or import that begins and ends outside of that part is not recognised.
const MIN_WORD_CHARACTERS = 3;
const HASH_COMMENTS = new Set(["py", "rb", "sh", "bash", "zsh", "fish", "pl", "r", "ex", "exs", "jl", "yml", "yaml", "toml", "tf", "nix", "mk"]);
const DASH_COMMENTS = new Set(["sql", "lua", "hs", "elm"]);
// Strings and escaped characters come first, so that nothing in them is taken for a comment. A quote without its pair is no string.
const QUOTED = /\\.|(["'`])(?:\\.|(?!\1)[^\\])*\1/;
const SLASH_MARKS = /(?<=^|[\s;,(){}])\/[/*]|<!--/;
const DASH_MARKS = /(?<=^|\s)(?:--|\/\*)/;
const HASH_MARKS = /(?<=^|\s)#/;
const CLOSERS = { "/*": "*/", "<!--": "-->" };
const IN_BLOCK_COMMENT = /^\*(?:[\s/]|$)/;
const IMPORTS = [/^import\s/, /^use\s[^()]*;$/, /^using (?:static |namespace )?[\w.:]+;$/, /^from .* import\b/, /^export .* from ["']/, /^#\s*include\b/];
const OPENS_BRACES = [/^import\s[^{}()="']*\{[^}]*$/, /^export(?: type)? ?\{[^}]*$/, /^use\s[\w:]*\{[^}]*$/];
const OPENS_PARENS = /^import \($|^from .* import \([^)]*$/;
const ENDS_IMPORT = /^\}\s*from ["']/;
const IMPORTED_NAME = /^[\w$ ]+,?$/;

function marksOf(path) {
  const extension = path.toLowerCase().split(".").at(-1);
  if (HASH_COMMENTS.has(extension)) return HASH_MARKS;
  return DASH_COMMENTS.has(extension) ? DASH_MARKS : SLASH_MARKS;
}

/** A line without its comments, and what ends the one that goes on after it. `closer` is that of the line before. */
function uncommented(text, closer, marks) {
  if (closer) {
    const end = text.indexOf(closer);
    return end === -1 ? { code: "", closer } : uncommented(text.slice(end + closer.length), null, marks);
  }
  const found = [...text.matchAll(new RegExp(`${QUOTED.source}|(?<mark>${marks.source})`, "g"))].find(({ groups }) => groups.mark);
  if (!found) return { code: text, closer: null };
  const { mark } = found.groups;
  const before = text.slice(0, found.index);
  if (!CLOSERS[mark]) return { code: before, closer: null };
  const rest = uncommented(text.slice(found.index + mark.length), CLOSERS[mark], marks);
  return { code: before + rest.code, closer: rest.closer };
}

function withoutComments(texts, path) {
  const marks = marksOf(path);
  let closer = null;
  return texts.map((text) => {
    // A block comment that began above the part shown.
    if (closer === null && IN_BLOCK_COMMENT.test(text)) return "";
    const read = uncommented(text, closer, marks);
    closer = read.closer;
    return read.code.trim();
  });
}

/** What ends the import that begins on this line and goes on after it, or null. */
function importCloserOf(code) {
  if (OPENS_PARENS.test(code)) return ")";
  return OPENS_BRACES.some((form) => form.test(code)) ? "}" : null;
}

/** How many lines before `index` are names of the import that ends there and began above the part shown. */
function namesBefore(codes, index) {
  if (!ENDS_IMPORT.test(codes[index])) return 0;
  const others = codes.slice(0, index).toReversed();
  const names = others.findIndex((other) => !IMPORTED_NAME.test(other));
  return names === -1 ? others.length : names;
}

function importLines(codes) {
  const lines = new Set();
  let closer = null;
  codes.forEach((code, index) => {
    if (closer !== null) {
      lines.add(index);
      if (code.includes(closer)) closer = null;
      return;
    }
    closer = importCloserOf(code);
    if (closer !== null || ENDS_IMPORT.test(code) || IMPORTS.some((form) => form.test(code))) lines.add(index);
    Array.from({ length: namesBefore(codes, index) }, (_, back) => lines.add(index - 1 - back));
  });
  return lines;
}

const isTelling = (code) => (code.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_WORD_CHARACTERS;

/** For each line of a hunk its code, or null when that says nothing about what the file does. */
export function tellingCode(texts, path) {
  const codes = withoutComments(texts, path);
  const imports = importLines(codes);
  return codes.map((code, index) => (isTelling(code) && !imports.has(index) ? code : null));
}

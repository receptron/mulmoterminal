// Which lines of a file say something about its behaviour: not a comment, an import or only brackets. Read from the part a
// diff shows, so a comment or import that begins and ends outside of it is not recognised.
const MIN_WORD_CHARACTERS = 3;
const HASH_COMMENTS = new Set(["py", "rb", "sh", "bash", "zsh", "fish", "pl", "r", "ex", "exs", "jl", "yml", "yaml", "toml", "tf", "nix", "mk"]);
const DASH_COMMENTS = new Set(["sql", "lua", "hs", "elm"]);
const COMMENT_STARTS = ["//", "/*", "*/", "* ", "<!--", "-->"];
const IMPORTS = [/^import\s/, /^use\s[^()]*;$/, /^using (?:static |namespace )?[\w.:]+;$/, /^from .* import\b/, /^export .* from ["']/, /^#\s*include\b/];
const OPENS_BRACES = [/^import\s[^{}()="']*\{[^}]*$/, /^export(?: type)? ?\{[^}]*$/, /^use\s[\w:]*\{[^}]*$/];
const OPENS_PARENS = /^import \($|^from .* import \([^)]*$/;
// The spaces tell it from a glob or a regular expression.
const OPENS_COMMENT_AFTER_CODE = /\s\/\*(?:\s|\*|$)/;
const ENDS_IMPORT = /^\}\s*from ["']/;
const IMPORTED_NAME = /^[\w$ ]+,?$/;

const extensionOf = (path) => path.toLowerCase().split(".").at(-1);
const isTelling = (text) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_WORD_CHARACTERS;

function isCommentOrImport(text, extension) {
  if (text === "*" || COMMENT_STARTS.some((start) => text.startsWith(start))) return true;
  if (text.startsWith("#") && HASH_COMMENTS.has(extension)) return true;
  if (text.startsWith("--") && DASH_COMMENTS.has(extension)) return true;
  return ENDS_IMPORT.test(text) || IMPORTS.some((form) => form.test(text));
}

// Without a quote after it, so that it is not part of a string.
const SLASH_COMMENT = /\s\/\/[^"'`]*$/;
const HASH_COMMENT = /\s#[^"'`]*$/;
const BLOCK_COMMENT = /\s\/\*[^"'`]*$/;

/** A line without the comment behind its code. */
export function codeOf(text, path) {
  const line = HASH_COMMENTS.has(extensionOf(path)) ? HASH_COMMENT : SLASH_COMMENT;
  const found = [line, BLOCK_COMMENT].map((form) => text.search(form)).filter((start) => start > 0);
  const code = text.slice(0, Math.min(text.length, ...found)).trimEnd();
  const behind = text.slice(code.length);
  // Code can follow a comment in the middle of a line.
  return behind.includes("*/") && !behind.endsWith("*/") ? text : code;
}

/** What ends the comment or import that begins on this line and goes on after it, or null. */
function closerOf(text) {
  if (text.startsWith("/*") && !text.includes("*/")) return "*/";
  if (text.startsWith("<!--") && !text.includes("-->")) return "-->";
  if (OPENS_PARENS.test(text)) return ")";
  return OPENS_BRACES.some((form) => form.test(text)) ? "}" : null;
}

/** How many lines before `index` are names of the import that ends there and began above the part shown. */
function namesBefore(texts, index) {
  if (!ENDS_IMPORT.test(texts[index])) return 0;
  const others = texts.slice(0, index).toReversed();
  const names = others.findIndex((other) => !IMPORTED_NAME.test(other));
  return names === -1 ? others.length : names;
}

/** For the lines of one hunk of the old file, whether each is telling. */
export function areTelling(texts, path) {
  const extension = extensionOf(path);
  const others = new Set();
  let closer = null;
  texts.forEach((text, index) => {
    if (closer !== null) {
      others.add(index);
      if (text.includes(closer)) closer = null;
      return;
    }
    closer = closerOf(text);
    if (closer !== null || isCommentOrImport(text, extension)) others.add(index);
    Array.from({ length: namesBefore(texts, index) }, (_, back) => others.add(index - 1 - back));
    const opened = text.search(OPENS_COMMENT_AFTER_CODE);
    if (closer === null && opened > 0 && !text.slice(opened).includes("*/")) closer = "*/";
  });
  return texts.map((text, index) => !others.has(index) && isTelling(text));
}

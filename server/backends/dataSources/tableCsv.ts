// A fetched table as the CSV presentSpreadsheet and a spreadsheet application read, for every data
// source: a cell that could be taken for a formula is kept as text.

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;
// A spreadsheet can read a cell starting with one of these as a formula: presentSpreadsheet does for =,
// and Excel or LibreOffice opening the saved file for all four. An apostrophe before one makes the cell
// text (presentSpreadsheet shows the text after it). A plain number keeps its sign, and a lone symbol
// such as the "-" sources use for "no figure" cannot be a formula, so both are left as they are.
const FORMULA_START = /^[=+\-@]/;
const isPlainNumber = (cell: string): boolean => Number.isFinite(Number(cell));
const mayBeFormula = (cell: string): boolean => cell.length > 1 && FORMULA_START.test(cell) && !isPlainNumber(cell);
const asText = (cell: string): string => (mayBeFormula(cell) ? `'${cell}` : cell);
const quoted = (cell: string): string => (NEEDS_QUOTES.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
const csvCell = (cell: string): string => quoted(asText(cell));

export function toCsv(header: string[], rows: string[][]): string {
  const lines = [header, ...rows].map((cells) => cells.map(csvCell).join(","));
  return `${lines.join("\n")}\n`;
}

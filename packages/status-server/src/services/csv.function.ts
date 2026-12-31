/**
 * How a text begins that gets the mark: like a formula, which a spreadsheet would run (OWASP, "CSV Injection"), or with the mark
 * itself, so that a reader can tell the two apart.
 */
const markedStart = /^['=+\-@\t\r]/;

/**
 * Writes one cell of a CSV file (RFC 4180).
 *
 * @param text - what stands in it.
 * @returns the cell. One that begins like a formula gets an apostrophe before it, so that a spreadsheet shows it as text.
 *   {@link readCsvCell} takes it away.
 */
function toCell(text: string): string {
  const shown = markedStart.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(shown) ? `"${shown.replaceAll('"', '""')}"` : shown;
}

/**
 * Undoes the apostrophe of {@link writeCsv}, for whoever reads such a file back: `'+a@example.com` is another valid address than
 * `+a@example.com`.
 *
 * @param cell - the cell, its quotation marks taken off already.
 * @returns the text. An apostrophe that stands before anything else is of the text itself, and stays.
 */
export function readCsvCell(cell: string): string {
  return cell.startsWith("'") && markedStart.test(cell.slice(1)) ? cell.slice(1) : cell;
}

/**
 * Writes a CSV file.
 *
 * @param columns - the names of the columns, for the first line.
 * @param rows - the cells of each line, in the order of the columns.
 * @returns the file.
 */
export function writeCsv(
  columns: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
): string {
  return [columns, ...rows].map((cells) => `${cells.map(toCell).join(',')}\n`).join('');
}

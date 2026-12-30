/** What makes a spreadsheet take a cell for a formula and run it (OWASP, "CSV Injection"). */
const formulaStart = /^[=+\-@\t\r]/;

/**
 * Writes one cell of a CSV file (RFC 4180).
 *
 * @param text - what stands in it.
 * @returns the cell. One that begins like a formula gets an apostrophe before it, so that a spreadsheet shows it as text.
 */
function toCell(text: string): string {
  const shown = formulaStart.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(shown) ? `"${shown.replaceAll('"', '""')}"` : shown;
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

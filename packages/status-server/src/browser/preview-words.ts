/** The marks of a component in trouble, the worst first (F50, look guide §7). */
const troubleMarks = ['major', 'partial', 'degraded'];

/**
 * Splits the text of an update into the paragraphs the page draws. It has to do what `renderUpdateText` does on the server;
 * a test compares the two.
 *
 * @param text - the text as typed.
 * @returns the paragraphs.
 */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\r?\n[ \t]*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '');
}

/**
 * Chooses the mark of an open incident: that of its worst component. It has to do what `resolveIncidentState` does on the
 * server for one without an impact; a test compares the two.
 *
 * @param marks - the marks of its components.
 * @returns the mark.
 */
export function chooseWorstMark(marks: readonly string[]): string {
  return troubleMarks.find((mark) => marks.includes(mark)) ?? 'unknown';
}

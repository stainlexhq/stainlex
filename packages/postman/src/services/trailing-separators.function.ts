/**
 * Removes every trailing character that is one of `separators`, such as the slashes at the end of a URL or the
 * path separators at the end of a directory.
 *
 * @remarks
 * This walks back from the end once, so it takes linear time however the text is shaped. The regular expression
 * it replaces, `/\/+$/`, is polynomial on a long run of separators that is not at the end: the engine retries the
 * run from every start, so the text of a command-line flag (`--api-url`, `--out`) could stall a run (CodeQL
 * js/polynomial-redos).
 *
 * @param text - the text to trim, such as the value of `--api-url` or `--out`.
 * @param separators - the characters to remove from the end, each one a character of this string.
 * @returns `text` without its trailing separators; empty when `text` is only separators.
 */
export function removeTrailingSeparators(text: string, separators: string): string {
  let end = text.length;
  while (end > 0 && separators.includes(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(0, end);
}

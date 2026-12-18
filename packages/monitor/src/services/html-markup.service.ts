import { htmlEntities } from '../constants/html-run-report.constant.js';
import type { IHtmlStatusMark } from '../interfaces/i-html-status-mark.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/** The pattern of every character {@link htmlEntities} replaces. */
const htmlSpecialCharacters = /[&<>"']/g;

/**
 * The markup pieces every monitor HTML page writes the same way (design §4.11): redacted and escaped text, a fact,
 * a status mark, LF-ended lines. Shared by the run report and the dashboard so a value is never written raw.
 */
export class HtmlMarkupService {
  constructor(private readonly redactor: SecretRedactionService = new SecretRedactionService()) {}

  /**
   * The text with the run's secrets removed, then HTML-escaped: the only way a value reaches a page.
   *
   * @param text - any value from a report or a link.
   * @param redactionSet - the run's secrets.
   * @returns the text, safe in an element or a quoted attribute.
   */
  escape(text: string, redactionSet: IRedactionSet): string {
    return this.redactor
      .redact(text, redactionSet)
      .replace(htmlSpecialCharacters, (character) => htmlEntities.get(character) ?? character);
  }

  /**
   * One fact of a `<dl>`: its title and value, each redacted and escaped, in a `<div>` so a grid or a flex row can
   * lay the pair out as one item.
   *
   * @param title - the fact's name, such as `Environment`.
   * @param value - its value.
   * @param redactionSet - the run's secrets.
   * @returns `<div><dt>title</dt><dd>value</dd></div>`.
   */
  renderFact(title: string, value: string, redactionSet: IRedactionSet): string {
    return `<div><dt>${this.escape(title, redactionSet)}</dt><dd>${this.escape(value, redactionSet)}</dd></div>`;
  }

  /**
   * A status as its word beside its mark; the word is written from a constant or escaped by the caller.
   *
   * @param mark - the word and the mark's class.
   * @returns `<span class="st <class>">word</span>`.
   */
  renderStatus(mark: IHtmlStatusMark): string {
    return `<span class="st ${mark.markClass}">${mark.text}</span>`;
  }

  /**
   * Joins lines, each ended by LF.
   *
   * @param lines - the lines, without their ends.
   * @returns the text, ending in LF.
   */
  joinLines(lines: readonly string[]): string {
    return `${lines.join('\n')}\n`;
  }
}

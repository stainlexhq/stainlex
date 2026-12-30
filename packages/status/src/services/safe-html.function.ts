import { HtmlMarkupService, type IRedactionSet } from '@stainlex/monitor';

import { HtmlAttributeUnquotedException } from '../exceptions/html-attribute-unquoted.exception.js';

/** The monitor's markup service redacts and then escapes. No value here is a run's secret, so nothing is redacted. */
const markupService = new HtmlMarkupService();

const nothingToRedact: IRedactionSet = { secrets: [] };

/**
 * Markup that is safe to send. Only {@link safeHtml} and the two callers of {@link trustRenderedMarkup} make one: its constructor is not exported, and its private field keeps
 * a string or a look-alike object from passing for it.
 */
class SafeHtml {
  readonly #markup: string;

  constructor(markup: string) {
    this.#markup = markup;
  }

  /** @returns the markup as text, for the body of an answer. */
  toString(): string {
    return this.#markup;
  }
}

export type { SafeHtml };

/**
 * Takes markup that a renderer made from text it had escaped itself, or HTML that an owner wrote for the page. Only
 * `IncidentMarkdownService` and `CustomHtmlService` may call it, which a lint rule keeps so: anywhere else, use {@link safeHtml}.
 *
 * @param markup - the renderer's markup.
 * @returns the same markup.
 */
export function trustRenderedMarkup(markup: string): SafeHtml {
  return new SafeHtml(markup);
}

/** What can stand in a template of {@link safeHtml}. A string is always text, never markup. */
export type HtmlValue = string | number | SafeHtml | readonly SafeHtml[];

/** @returns the value as markup: escaped, unless it is safe already. */
function toMarkup(value: HtmlValue): string {
  if (value instanceof SafeHtml) {
    return value.toString();
  }
  return typeof value === 'object'
    ? value.join('')
    : markupService.escape(String(value), nothingToRedact);
}

/**
 * The one way to make HTML in the public page and in the admin: a tagged template that escapes every value put into it. Whatever draws a page
 * takes {@link SafeHtml} and not a string, so text that was not escaped does not compile.
 *
 * @param literals - the parts of the template written in the code, which are the markup.
 * @param values - the values between them.
 * @returns the markup.
 * @remarks
 * A value in an attribute needs quotes around it; without them this throws. Escaping does not make an address safe to
 * follow: check the scheme of a link that comes from outside.
 */
export function safeHtml(
  literals: TemplateStringsArray,
  ...values: readonly HtmlValue[]
): SafeHtml {
  let markup = literals[0] ?? '';
  values.forEach((value, index) => {
    if (literals[index]?.endsWith('=') === true) {
      throw new HtmlAttributeUnquotedException();
    }
    markup += `${toMarkup(value)}${literals[index + 1] ?? ''}`;
  });
  return new SafeHtml(markup);
}

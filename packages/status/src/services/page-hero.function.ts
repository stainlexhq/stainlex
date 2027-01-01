import type { PageState } from '../interfaces/i-page-state.js';
import type { IPageFact } from '../interfaces/i-page-fact.js';
import type { IPageHero } from '../interfaces/i-page-hero.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws the top of a public page: its headline, the line under it and the facts (F50 look §4).
 *
 * @param hero - what it says.
 * @returns the section, with the page's one `<h1>`.
 */
export function renderPageHero({
  title,
  tone = null,
  attributes = '',
  above = null,
  lede = null,
  facts = [],
  factAttributes,
}: IPageHero): SafeHtml {
  return safeHtml`<section class="status-hero${describeTone(tone)}" data-status-key="headline"${attributes}><div class="container">
${above === null ? '' : safeHtml`${above}\n`}<h1>${title}</h1>
${lede === null ? '' : safeHtml`<p class="status-lede">${lede}</p>\n`}${renderFacts(facts, factAttributes)}</div></section>`;
}

/** @returns the class with the colours of a state. */
function describeTone(tone: PageState | null): string {
  return tone === null ? '' : ` is-${tone}`;
}

/** @returns the facts; nothing without one. */
function renderFacts(
  facts: readonly IPageFact[],
  attributes: SafeHtml | string = '',
): SafeHtml | string {
  return facts.length === 0
    ? ''
    : safeHtml`<dl class="status-facts"${attributes}>${facts.map(renderFact)}</dl>
`;
}

/** @returns one fact under the headline. */
function renderFact({ isFigure, label, value }: IPageFact): SafeHtml {
  return safeHtml`<div><dt>${label}</dt><dd${isFigure ? safeHtml` class="figure"` : ''}>${value}</dd></div>`;
}

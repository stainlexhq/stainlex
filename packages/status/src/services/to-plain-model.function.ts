import type { ISiteModel } from '../interfaces/i-site-model.js';

/**
 * Leaves out what a team has added to the look of its page, for one edition in which that hides the news (F50, D263).
 *
 * @param model - the page.
 * @returns the page in the look of stainlex; the same model when the team has added nothing.
 */
export function toPlainModel(model: ISiteModel): ISiteModel {
  const { customCss, customFooterHtml, customHeaderHtml } = model.page;
  const isPlain = [customCss, customFooterHtml, customHeaderHtml].every((text) => text === null);
  const noCustomTexts = { customCss: null, customHeaderHtml: null, customFooterHtml: null };
  return isPlain ? model : { ...model, page: { ...model.page, ...noCustomTexts } };
}

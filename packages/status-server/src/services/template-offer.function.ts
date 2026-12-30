import type { TemplateKind, TemplateService } from '@stainlex/status';

import type { ITemplateOffer } from '../interfaces/i-template-offer.js';
import { templateWords } from '../constants/template-words.constant.js';
import { safeHtml } from './safe-html.function.js';

const { picker: words } = templateWords;

/**
 * Finds the templates a form offers, and what the one a person picked fills in (F50, SP-40, SP-64). Nothing is published:
 * the form is only filled, and the person still presses its button.
 *
 * @param templates - reads the templates.
 * @param request - the request for the form; the picked template is in its `template` parameter.
 * @param pageId - the page.
 * @param kind - what the form adds.
 * @returns the box to pick from, and the filling.
 */
export async function offerTemplates(
  templates: TemplateService,
  request: Request,
  pageId: string,
  kind: TemplateKind,
): Promise<ITemplateOffer> {
  const { pathname, searchParams } = new URL(request.url);
  const pickedId = searchParams.get('template');
  const [listed, filling] = await Promise.all([
    templates.list(pageId),
    pickedId === null ? null : templates.fill(pageId, pickedId, kind),
  ]);
  const ofKind = listed.filter((template) => template.kind === kind);
  if (ofKind.length === 0) {
    return { picker: '', filling: null };
  }
  const options = ofKind.map(
    ({ id, name }) =>
      safeHtml`<option value="${id}"${id === pickedId ? ' selected' : ''}>${name}</option>`,
  );
  const picker = safeHtml`<form class="panel template-picker" method="get" action="${pathname}">
<div class="panel-header"><h2 class="panel-title">${words.title}</h2></div>
<div class="form-section"><label class="label" for="template">${words.label}</label><select class="input" id="template" name="template">${options}</select></div>
<div class="form-send"><p>${words.consequence}</p><button class="button button-secondary">${words.button}</button></div>
</form>
`;
  return { picker, filling };
}

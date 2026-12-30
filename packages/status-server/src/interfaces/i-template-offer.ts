import type { ITemplateFilling } from '@stainlex/status';

import type { SafeHtml } from '../services/safe-html.function.js';

/** What a form that adds something offers: the templates of its kind, and the one a person has picked (F50, SP-40, SP-64). */
export interface ITemplateOffer {
  /** The box to pick one; nothing when the page has no template of this kind. */
  picker: SafeHtml | '';
  /** What the picked template fills in; `null` when none is picked, or it is not there for this kind. */
  filling: ITemplateFilling | null;
}

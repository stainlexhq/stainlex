import { draftRules, type IComponent } from '@stainlex/status';

import { automaticWords as words } from '../constants/automatic-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { ITellOffer } from '../interfaces/i-tell-offer.js';
import { renderMessage } from './admin-message.function.js';
import { toComponentPath } from './component-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { tellFields } from './tell-form.function.js';

const switchName = 'isAutomatic';
const tellName = 'isAutomaticTold';

/** The two switches, as somebody chose them. */
type AutomaticSwitches = Partial<Pick<IComponent, 'isAutomatic' | 'isAutomaticTold'>>;

/**
 * Draws and reads the switch "Publish without asking" on a component's screen, and the one that also tells subscribers (F50, design
 * part 2 §6.6). It is a form of its
 * own, so that nobody turns it on while they save something else.
 */
export class ComponentAutomaticFormService {
  /** @param tools - what the screens of the components work with. */
  constructor(private readonly tools: IComponentScreenTools) {}

  /**
   * Draws the panel: the switch for an editor, what it is set to for anybody else.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @param chosen - what somebody chose and could not save; without it, what is set.
   * @returns the panel.
   */
  async renderPanel(
    view: IComponentScreenView,
    component: IComponent,
    chosen: AutomaticSwitches = {},
  ): Promise<SafeHtml> {
    const { isAutomatic: isOn, isAutomaticTold } = { ...component, ...chosen };
    const offer = await this.tools.tells.findOffer(view.page.id, [component.id]);
    if (!view.isEditor) {
      const { savedOff, savedOn } = tellWords.automatic;
      const told = isOn && offer !== null ? ` ${isAutomaticTold ? savedOn : savedOff}` : '';
      return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.title}</h2></div>
<p class="panel-body">${isOn ? words.isOn : words.isOff}${told}</p></section>`;
    }
    const { forms, changeForms } = this.tools;
    const field = { name: switchName, label: words.switchLabel, isOn };
    const limit = words.limit(draftRules.automaticPerDay);
    return forms.renderForm({
      title: words.title,
      path: toComponentPath(component),
      member: view.member,
      hiddenFields: changeForms.createFields(view.page, { action: 'automatic' }),
      sections: [
        safeHtml`${forms.renderSwitch(field)}<p class="hint">${words.whenOn}</p>${this.renderTellSwitch(offer, isAutomaticTold)}<p class="hint">${words.whoTouches} ${limit}</p><p class="hint">${words.whenOff}</p>`,
      ],
      consequence: words.saveWill,
      buttonLabel: words.save,
      isSecondary: true,
    });
  }

  /** @returns the second switch: telling many people on a machine's word is a choice of its own; nothing when nobody can sign up. */
  private renderTellSwitch(offer: ITellOffer | null, isOn: boolean): SafeHtml | string {
    if (offer === null) return '';
    const { hint, label } = tellWords.automatic;
    const field = { name: tellName, label, isOn };
    return safeHtml`<div class="when-automatic"><input type="hidden" name="${tellFields.offered}" value="yes">${this.tools.forms.renderSwitch(field)}<p class="hint">${hint(offer.count ?? 0)}</p></div>`;
  }

  /** @returns the switches of a sent form. The second one stays as it is when the form had none. */
  readSwitches(form: FormData): AutomaticSwitches {
    return {
      isAutomatic: form.has(switchName),
      ...(form.has(tellFields.offered) ? { isAutomaticTold: form.has(tellName) } : {}),
    };
  }

  /** @returns what the screen says after it was saved. */
  async renderSaved(
    { page }: IComponentScreenView,
    { id, isAutomatic, isAutomaticTold }: IComponent,
  ): Promise<SafeHtml> {
    const offer = await this.tools.tells.findOffer(page.id, [id]);
    const { savedOff, savedOn } = tellWords.automatic;
    const told = offer === null ? '' : ` ${isAutomaticTold ? savedOn : savedOff}`;
    return isAutomatic
      ? renderMessage({ tone: 'done', title: words.savedOn, text: `${words.savedOnText}${told}` })
      : renderMessage({ tone: 'done', title: words.savedOff, text: words.savedOffText });
  }
}

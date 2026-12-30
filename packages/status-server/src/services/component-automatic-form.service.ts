import { draftRules, type IComponent } from '@stainlex/status';

import { automaticWords as words } from '../constants/automatic-words.constant.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import { renderMessage } from './admin-message.function.js';
import { toComponentPath } from './component-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const switchName = 'isAutomatic';

/**
 * Draws and reads the switch "Publish without asking" on a component's screen (F50, design part 2 §6.6). It is a form of its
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
   * @param isOn - what somebody chose and could not save; without it, what is set.
   * @returns the panel.
   */
  renderPanel(
    view: IComponentScreenView,
    component: IComponent,
    isOn = component.isAutomatic,
  ): SafeHtml {
    if (!view.isEditor) {
      return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.title}</h2></div>
<p class="panel-body">${isOn ? words.isOn : words.isOff}</p></section>`;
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
        safeHtml`${forms.renderSwitch(field)}<p class="hint">${words.whenOn}</p><p class="hint">${words.whoTouches} ${limit}</p><p class="hint">${words.whenOff}</p>`,
      ],
      consequence: words.saveWill,
      buttonLabel: words.save,
      isSecondary: true,
    });
  }

  /** @returns whether the switch of a sent form is on. */
  readSwitch(form: FormData): boolean {
    return form.has(switchName);
  }

  /** @returns what the screen says after it was saved. */
  renderSaved({ isAutomatic }: IComponent): SafeHtml {
    return isAutomatic
      ? renderMessage({ tone: 'done', title: words.savedOn, text: words.savedOnText })
      : renderMessage({ tone: 'done', title: words.savedOff, text: words.savedOffText });
  }
}

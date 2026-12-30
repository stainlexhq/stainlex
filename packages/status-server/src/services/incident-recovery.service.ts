import {
  draftWords,
  type IIncident,
  type IIncidentChecks,
  IncidentState,
  joinNames,
} from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { renderIcon } from './admin-icon.function.js';
import { toIncidentPath } from './incident-facts.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { startForm } from './incident-form-state.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { toIncidentValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { TellChoiceService } from './tell-choice.service.js';
import { tellFields } from './tell-form.function.js';
import { renderUpdateText } from './update-text.function.js';

const { recovery: words } = incidentWords;

/** Offers to resolve an incident whose checks all pass again, with one press (F50, design part 2 §6.5). A person decides. */
export class IncidentRecoveryService {
  /**
   * @param fields - draws what every form about an incident sends.
   * @param tells - knows who will be told.
   */
  constructor(
    private readonly fields: IncidentFormService,
    private readonly tells: Pick<TellChoiceService, 'findOfferFor'>,
  ) {}

  /**
   * Draws the offer, with the very text that readers get.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident, which readers see and which is not over.
   * @param checks - what the checks say of its components.
   * @returns the message with the button, which says how many people are told; nothing while a check fails, or when the checks never saw this trouble.
   */
  async renderOffer(
    view: IIncidentScreenView,
    incident: IIncident,
    { isOver, passingSince, watchedNames }: IIncidentChecks,
  ): Promise<SafeHtml | string> {
    if (!isOver || passingSince === null) {
      return '';
    }
    const { nowMs, page, zone } = view;
    const offer = await this.tells.findOfferFor(page.id, incident);
    const peopleCount = offer?.count ?? 0;
    const message = draftWords.resolved(
      joinNames(watchedNames),
      watchedNames.length === 1,
      formatClockBeside(passingSince, nowMs, page.timeZone),
    );
    const hidden = this.fields.renderHidden(
      view,
      startForm(view, toIncidentValues(incident, zone.zoneId)),
      {
        ...{ action: 'update', state: IncidentState.resolved, message },
        ...(peopleCount === 0 ? {} : { [tellFields.offered]: 'yes', [tellFields.choice]: 'on' }),
      },
    );
    const { resolve } = incidentWords.update;
    const label = peopleCount === 0 ? resolve : tellWords.andTell(words.resolve, peopleCount);
    const since = formatClockBeside(passingSince, nowMs, zone.zoneId);
    return safeHtml`<div class="message" role="status">${renderIcon('ok')}<div class="message-body"><p><b>${words.title(since)}</b> ${words.text}</p>
<div class="preview"><p class="sub-label">${incidentWords.readersSee}</p><div class="written">${renderUpdateText(message)}</div></div>
<form class="actions" method="post" action="${toIncidentPath(incident)}" autocomplete="off">${hidden}<button class="button">${label}</button></form></div></div>
`;
  }
}

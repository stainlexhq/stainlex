import { DeliveryState, SubscriberState } from '@stainlex/status';

import { backupRules } from '../constants/backup-rules.constant.js';
import { subscriberScreenWords } from '../constants/subscriber-screen-words.constant.js';
import type { ISubscriberPersonView, ISubscriberView } from '../interfaces/i-subscriber-screen.js';
import type { AdminFormService } from './admin-form.service.js';
import type { ChangeFormService } from './change-form.service.js';
import { renderConfirm } from './confirm-form.function.js';
import { formatDay } from './format-day.function.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderSubscriberState, toSubscriberPath } from './subscriber-content.service.js';

const { list: listWords, person: words } = subscriberScreenWords;

/** One line of what we keep: its name and its value. */
type Fact = readonly [string, SafeHtml | string];

/** Draws one subscriber for an owner: what we keep of them, and what can be done (F50, design part 3 §17). */
export class SubscriberPersonService {
  /**
   * @param forms - draws the forms.
   * @param changeForms - makes what every change carries.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
  ) {}

  /**
   * Draws everything under the address.
   *
   * @param view - who looks.
   * @param person - the subscriber.
   * @returns what we keep, then what can be done with it.
   */
  renderPerson(view: ISubscriberView, person: ISubscriberPersonView): SafeHtml {
    const acts = view.member.hasRecentSignIn ? this.renderActs(view, person) : '';
    return safeHtml`<div class="stack">${this.renderDetails(view, person)}${acts}</div>${this.renderDelete(view, person)}`;
  }

  private renderDetails({ zone }: ISubscriberView, person: ISubscriberPersonView): SafeHtml {
    const { confirmedAt, consent, createdAt, state } = person.record;
    const day = (atMs: number): string => formatDay(atMs, zone.zoneId);
    const facts: readonly Fact[] = [
      [words.state, renderSubscriberState(state)],
      ...this.listRefusal(person, day),
      [words.gets, describeScope(person)],
      [words.signedUp, day(createdAt)],
      [words.confirmed, confirmedAt === null ? words.notYet : day(confirmedAt)],
      [words.agreed, consent.text],
      [words.source, consent.source],
    ];
    const rows = facts.map(
      ([name, value]) => safeHtml`<div><dt>${name}</dt><dd>${value}</dd></div>
`,
    );
    return renderPanel(words.details, safeHtml`<dl class="details account-details">${rows}</dl>`);
  }

  private listRefusal(
    { file, record }: ISubscriberPersonView,
    day: (atMs: number) => string,
  ): readonly Fact[] {
    if (record.quarantinedAt === null) return [];
    const refused = file.emails.findLast(({ state }) => state === DeliveryState.refused);
    return [
      [words.refused, words.refusedSince(day(record.quarantinedAt), refused?.reason ?? null)],
    ];
  }

  /** @returns what can be taken back or does no harm, each with what it does and its button. */
  private renderActs(view: ISubscriberView, { record }: ISubscriberPersonView): SafeHtml {
    const { id, state } = record;
    const acts = [
      ...(state === SubscriberState.quarantined
        ? [this.renderAct(view, id, ['putBack', words.putBack, words.putBackText])]
        : []),
      this.renderAct(view, id, ['exportPerson', words.download, words.downloadText]),
    ];
    return renderPanel(words.access, safeHtml`<ul class="rows">${acts}</ul>`);
  }

  private renderAct(
    { member, page }: ISubscriberView,
    personId: string,
    [action, label, text]: readonly [string, string, string],
  ): SafeHtml {
    const fields = this.changeForms.createFields(page, { action, personId });
    const download = action === 'exportPerson' ? ' data-download' : '';
    return safeHtml`<li><form class="act-row" method="post" action="${toSubscriberPath(personId)}"${download}><div><p>${text}</p></div>${this.forms.renderToken(member)}${this.forms.renderHiddenFields(fields)}<button class="button button-secondary button-small">${label}</button></form></li>
`;
  }

  private renderDelete(
    { member, page }: ISubscriberView,
    { record }: ISubscriberPersonView,
  ): SafeHtml {
    const { address, id } = record;
    return renderConfirm(this.forms, {
      path: toSubscriberPath(id),
      member,
      hiddenFields: this.changeForms.createFields(page, { action: 'delete', personId: id }),
      summary: words.delete,
      question: words.question(address),
      text: words.deleteText(backupRules.dailyCount),
      buttonLabel: words.deleteIt,
      isOpen: false,
    });
  }
}

/** @returns what somebody hears of. */
function describeScope({ file }: ISubscriberPersonView): string {
  if (file.isWholePage) return listWords.wholePage;
  return file.components.length === 0 ? words.nothingLeft : file.components.join(', ');
}

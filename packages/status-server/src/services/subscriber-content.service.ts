import { SubscriberState } from '@stainlex/status';

import { formatCount } from '../browser/format-count.js';
import type { AdminIconName } from '../constants/admin-icons.constant.js';
import { subscriberScreenWords as words } from '../constants/subscriber-screen-words.constant.js';
import { subscribersPath } from '../constants/subscribers-path.constant.js';
import type {
  IListedSubscriber,
  ISubscriberCount,
  ISubscriberFilter,
} from '../interfaces/i-listed-subscriber.js';
import type { ISubscriberListView, ISubscriberView } from '../interfaces/i-subscriber-screen.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { formatDay } from './format-day.function.js';
import { renderPanel } from './incident-facts.function.js';
import { toSignInAddress } from './return-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** How many people one part of the list has. */
export const subscribersInList = 25;

/** The mark of each state. Whoever is told as they wished has none, since only news has a colour. */
const stateMarks: Readonly<Record<SubscriberState, readonly [string, AdminIconName] | null>> = {
  [SubscriberState.active]: null,
  [SubscriberState.unconfirmed]: ['state-scheduled', 'scheduled'],
  [SubscriberState.quarantined]: ['state-degraded', 'degraded'],
  [SubscriberState.held]: ['state-scheduled', 'scheduled'],
};

/** @returns the mark and the word of where a subscription stands. */
export function renderSubscriberState(state: SubscriberState): SafeHtml {
  const mark = stateMarks[state];
  return mark === null
    ? safeHtml`<span class="muted">${words.states[state]}</span>`
    : safeHtml`<span class="state ${mark[0]}">${renderIcon(mark[1])}${words.states[state]}</span>`;
}

/** @returns the screen of one person. It has their id and not their address, which proxies and browsers would keep. */
export function toSubscriberPath(id: string): string {
  return `${subscribersPath}?${new URLSearchParams({ person: id }).toString()}`;
}

/**
 * @returns the address of a list, or of the part of it beside somebody. It names them by when they came and their id, and not by
 *   a number: that would leave out as many people as have left since.
 */
function toListPath(
  { channel, state }: ISubscriberFilter,
  way?: 'newer' | 'older',
  person?: IListedSubscriber,
): string {
  const query = new URLSearchParams({
    ...(channel === undefined ? {} : { channel }),
    ...(state === undefined ? {} : { state }),
    ...(way === undefined || person === undefined
      ? {}
      : { [way]: `${String(person.createdAt)}-${person.id}` }),
  }).toString();
  return query === '' ? subscribersPath : `${subscribersPath}?${query}`;
}

/** Draws the counts, the lists and the forms of the screen of the subscribers (F50, design appendix §D, screen 10). */
export class SubscriberContentService {
  /** @param forms - draws the forms and their fields. */
  constructor(private readonly forms: AdminFormService) {}

  /**
   * Draws how many people there are.
   *
   * @param counts - how many, by channel and state.
   * @param isOwner - whether whoever looks may see who they are: each count leads to its list.
   * @returns the panel; nothing without anybody.
   */
  renderCounts(counts: readonly ISubscriberCount[], isOwner: boolean): SafeHtml | string {
    if (counts.length === 0) return '';
    const rows = counts.map(({ channel, count, state }) => {
      const label = words.counts.label(channel, state);
      const name = isOwner
        ? safeHtml`<a class="row-state" href="${toListPath({ channel, state })}">${label}</a>`
        : safeHtml`<span>${label}</span>`;
      return safeHtml`<li>${name}<span class="figure">${formatCount(count)}</span></li>
`;
    });
    return renderPanel(words.counts.title, safeHtml`<ul class="rows">${rows}</ul>`);
  }

  /**
   * Draws what an owner sees in the place of the list whose sign-in is old.
   *
   * @param path - the address of the screen, to come back to.
   * @returns the panel, with the way to a new sign-in.
   */
  renderSignInAgain(path: string): SafeHtml {
    const { button, text } = words.signInAgain;
    return safeHtml`<section class="panel"><p class="panel-body small">${text}</p><div class="panel-footer actions"><a class="button" href="${toSignInAddress(path)}">${button}</a></div></section>`;
  }

  /**
   * Draws the search. It is sent as a form and not as an address, so that no log keeps what was typed.
   *
   * @param view - who looks.
   * @param text - what was searched for.
   * @returns the form.
   */
  renderFind({ member }: ISubscriberView, text: string): SafeHtml {
    const field = this.forms.renderTextField({
      ...{ name: 'text', label: words.find.label, value: text, isRequired: true, maxLength: 254 },
    });
    return safeHtml`<form class="log-filter" method="post" action="${subscribersPath}" autocomplete="off">${this.forms.renderToken(member)}${this.forms.renderHiddenFields(new Map([['action', 'find']]))}${field}<button class="button button-secondary">${words.find.button}</button></form>`;
  }

  /**
   * Draws a part of a list, with the ways to the others.
   *
   * @param view - who looks.
   * @param list - the part.
   * @returns the panel.
   */
  renderList(view: ISubscriberView, list: ISubscriberListView): SafeHtml {
    const { filter, firstNumber: first, subscribers, total } = list;
    const { channel, state, text } = filter;
    if (total === 0) return this.renderNobody(filter);
    const isSearch = text !== undefined;
    const title = state === undefined ? words.list.title : this.nameList(channel, state);
    const range = words.list.range(first, first + subscribers.length - 1, total);
    const isCut = isSearch && total > subscribers.length;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${isSearch ? words.find.title : title}</h2><span class="small muted">${range}</span></div>
<ul class="rows">${subscribers.map((person) => this.renderRow(view, person))}</ul>${isCut ? safeHtml`<p class="panel-footer">${words.find.more(subscribers.length)}</p>` : ''}</section>
${this.renderPaging(list)}`;
  }

  /**
   * Draws the form that downloads everybody.
   *
   * @param view - who looks.
   * @returns the form.
   */
  renderExport({ member }: ISubscriberView): SafeHtml {
    const { button, consequence, format, formats, title } = words.export;
    return this.forms.renderForm({
      ...{ path: subscribersPath, member, title, consequence, buttonLabel: button },
      ...{ isSecondary: true, isDownload: true },
      hiddenFields: new Map([['action', 'export']]),
      sections: [
        this.forms.renderSegments({
          ...{ name: 'format', label: format, chosen: ['csv'] },
          options: Object.entries(formats).map(([value, label]) => ({ value, label })),
        }),
      ],
    });
  }

  private renderNobody({ state, text }: ISubscriberFilter): SafeHtml {
    const narrowed = state === undefined ? words.list.empty : words.list.nobody;
    const back = safeHtml` <a href="${subscribersPath}">${words.list.everybody}</a>`;
    return safeHtml`<section class="panel"><p class="panel-body small muted">${text === undefined ? narrowed : words.find.nobody}${text === undefined && state === undefined ? '' : back}</p></section>`;
  }

  private nameList(channel: ISubscriberFilter['channel'], state: SubscriberState): string {
    return channel === undefined ? words.states[state] : words.counts.label(channel, state);
  }

  private renderRow({ zone }: ISubscriberView, person: IListedSubscriber): SafeHtml {
    const { address, componentIds, createdAt, id, isWholePage, state } = person;
    const scope = isWholePage ? words.list.wholePage : words.list.components(componentIds.length);
    const since = words.list.since(scope, formatDay(createdAt, zone.zoneId));
    return safeHtml`<li class="row-long"><div><a class="row-title" href="${toSubscriberPath(id)}">${address}</a><p>${since}</p></div>${stateMarks[state] === null ? '' : renderSubscriberState(state)}</li>
`;
  }

  /** @returns the ways to the parts beside this one, and from a narrowed list back to everybody. A search has one part. */
  private renderPaging({
    filter,
    firstNumber,
    subscribers,
    total,
  }: ISubscriberListView): SafeHtml | string {
    const isNarrowed = filter.state !== undefined || filter.text !== undefined;
    const isLast = filter.text !== undefined || firstNumber + subscribers.length > total;
    const links: ReadonlyArray<readonly [string, string]> = [
      ...(isNarrowed ? [[words.list.everybody, subscribersPath] as const] : []),
      ...(firstNumber > 1
        ? [[words.list.newer, toListPath(filter, 'newer', subscribers[0])] as const]
        : []),
      ...(isLast
        ? []
        : [[words.list.older, toListPath(filter, 'older', subscribers.at(-1))] as const]),
    ];
    if (links.length === 0) return '';
    const buttons = links.map(
      ([label, path]) => safeHtml`<a class="button button-secondary" href="${path}">${label}</a>`,
    );
    return safeHtml`<nav class="actions" aria-label="${words.title}">${buttons}</nav>`;
  }
}

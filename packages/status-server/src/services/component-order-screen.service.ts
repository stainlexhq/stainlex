import { ChangeRefusal, ChangeRefusedException, type IComponentGroup } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IMovedRow } from '../interfaces/i-moved-row.js';
import type { IOrderedRow } from '../interfaces/i-ordered-row.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderMessage } from './admin-message.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readList, readText, requireText } from './sent-form.function.js';

const { order: words, list } = componentWords;

/** What a button of a row, or a row that was dragged, sends. */
const movePattern = /^(up|down|place):[a-z0-9]+$/;

/** How far each button moves a row. A dragged row is in its new place already. */
const steps: ReadonlyMap<string, number> = new Map([
  ['up', -1],
  ['down', 1],
]);

/** @returns the ids with one of them moved by a step; as they were when it is at the end already. */
function moveId(ids: readonly string[], id: string, step: number): readonly string[] {
  const place = ids.indexOf(id);
  const newPlace = place + step;
  if (place < 0 || newPlace < 0 || newPlace >= ids.length) {
    return ids;
  }
  return ids.toSpliced(place, 1).toSpliced(newPlace, 0, id);
}

/**
 * Puts the components and the groups in order (F50, SP-13): two buttons in each row, for a thumb and for a keyboard. With
 * the script a mouse can also drag a row.
 */
export class ComponentOrderScreenService {
  /** @param tools - what the screens of the components work with. */
  constructor(private readonly tools: IComponentScreenTools) {}

  /** @returns whether a sent form moves a row. */
  isOrderForm(form: FormData): boolean {
    return form.has('move');
  }

  /**
   * Draws the screen.
   *
   * @param view - the components as they are.
   * @param moved - the row that was moved last; the keyboard goes on from its button.
   * @param setback - why the last move was not made.
   * @returns the answer.
   */
  showOrder(
    view: IComponentScreenView,
    moved: IMovedRow | null,
    setback: Pick<IChangeSetback, 'title' | 'text'> | null = null,
  ): Response {
    const lists = [this.renderList(view, null, moved)];
    for (const group of view.groups) {
      lists.push(this.renderList(view, group, moved));
    }
    const drawn = lists.filter((drawnList) => drawnList !== null);
    const message = setback === null ? '' : renderMessage({ tone: 'ask', ...setback });
    const hint = drawn.length === 0 ? words.nothingToOrder : words.explanation;
    const screen = {
      title: words.title,
      back: { path: '/components', label: list.title },
      menuPath: '/components',
      member: view.member,
      actions: safeHtml`<a class="button button-secondary" href="/components">${words.done}</a>`,
      content: safeHtml`${message}<div class="stack"><p class="small muted">${hint}<span class="drag-hint" hidden>${words.dragHint}</span></p>
${drawn}</div>`,
    };
    return this.tools.pages.toResponse(view.page, screen, setback === null ? 200 : 409);
  }

  /**
   * Moves the row a form asks for.
   *
   * @param form - the form as sent, with the order the person was looking at.
   * @param view - the components as they are.
   * @returns the way back to the screen; or the screen as it is now, when somebody else changed the order.
   */
  async moveRow(form: FormData, view: IComponentScreenView): Promise<Response> {
    const { changeForms, content, pages } = this.tools;
    const { page, member } = view;
    const [direction = '', id = ''] = requireText(form, 'move', movePattern).split(':');
    const groupId = readText(form, 'groupId');
    const order = moveId(readList(form, 'order'), id, steps.get(direction) ?? 0);
    const request = changeForms.readRequest(form, page, member, `${direction}-${id}`);
    try {
      await content.componentOrder.order(request, groupId === '' ? null : groupId, order);
    } catch (error) {
      return this.askAgain(error, view, id);
    }
    return pages.toRedirect('/components', { view: 'order', moved: id, by: direction });
  }

  /** @returns the order as it is now, and which move was not made. */
  private async askAgain(
    error: unknown,
    { member }: IComponentScreenView,
    id: string,
  ): Promise<Response> {
    const title = await this.describeSetback(error, member);
    const view = await this.tools.views.readView(member);
    const row = [...view.components, ...view.groups].find((candidate) => candidate.id === id);
    return this.showOrder(view, null, { title, text: words.notMoved(row?.name ?? '') });
  }

  /** @returns why the move was not made. A row that has left its list in the meantime is a reason too. */
  private async describeSetback(error: unknown, member: ISignedInMember): Promise<string> {
    if (error instanceof ChangeRefusedException && error.refusal === ChangeRefusal.orderOutdated) {
      return words.outdated;
    }
    return (await this.tools.setbacks.describe(error, words.subject, member)).title;
  }

  /** @returns one list to put in order; `null` when it has fewer than two rows. */
  private renderList(
    view: IComponentScreenView,
    group: IComponentGroup | null,
    moved: IMovedRow | null,
  ): SafeHtml | null {
    const rows = this.listRows(view, group);
    if (rows.length < 2) {
      return null;
    }
    const { forms, changeForms } = this.tools;
    const fields = changeForms.createFields(view.page, {
      groupId: group?.id ?? '',
      order: rows.map(({ id }) => id).join(' '),
    });
    return safeHtml`<form class="panel" method="post" action="/components" autocomplete="off" data-order>
<div class="panel-header"><h2 class="panel-title">${group?.name ?? words.page}</h2></div>
${forms.renderToken(view.member)}${forms.renderHiddenFields(fields)}
<ul class="rows">${rows.map((row, place) => this.renderRow(row, [place, rows.length], moved))}</ul>
</form>
`;
  }

  /** @returns the rows of a group; or of the page, where groups stand among the components without one. */
  private listRows(
    { components, groups }: IComponentScreenView,
    group: IComponentGroup | null,
  ): readonly IOrderedRow[] {
    const members = components.filter(({ groupId }) => groupId === (group?.id ?? null));
    const rows = members.map(({ id, name, position }) => ({ id, name, note: '', position }));
    if (group !== null) {
      return rows;
    }
    const groupRows = groups.map(({ id, name, position }) => {
      const count = components.filter(({ groupId }) => groupId === id).length;
      return { id, name, note: componentWords.countComponents(count), position };
    });
    return [...rows, ...groupRows].toSorted((a, b) => a.position - b.position);
  }

  private renderRow(
    { id, name, note }: IOrderedRow,
    [place, count]: readonly [number, number],
    moved: IMovedRow | null,
  ): SafeHtml {
    const isFirst = place === 0;
    const isLast = place === count - 1;
    const isMoved = moved?.id === id;
    // A button that can do nothing cannot have the keyboard either, so at an end the other one gets it.
    const isDownNext = isFirst || (moved?.direction === 'down' && !isLast);
    const noteLine = note === '' ? '' : safeHtml`<p>${note}</p>`;
    const describedBy = `place-${id}`;
    const renderButton = (direction: string, label: string, isAtEnd: boolean): SafeHtml => {
      const hasFocus = isMoved && isDownNext === (direction === 'down');
      return safeHtml`<button class="button button-secondary" name="move" value="${direction}:${id}" aria-describedby="${describedBy}"${isAtEnd ? ' disabled' : ''}${hasFocus ? ' autofocus' : ''}>${label}<span class="hidden-text">: ${name}</span></button>`;
    };
    return safeHtml`<li class="row-wide" data-row="${id}"><div><span class="row-title">${name}</span>${noteLine}<span class="hidden-text" id="${describedBy}">${words.place(place + 1, count)}</span></div><div class="actions">${renderButton('up', words.up, isFirst)}${renderButton('down', words.down, isLast)}</div></li>
`;
  }
}

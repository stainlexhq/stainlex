import { ChangeRefusal, ChangeRefusedException } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type {
  ILinkedPageGroup,
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import type { IMovedRow } from '../interfaces/i-moved-row.js';
import type { IOrderedRow } from '../interfaces/i-ordered-row.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderMessage } from './admin-message.function.js';
import { linkedPageListPath } from './linked-page-facts.function.js';
import { arrangeLinkedPages, listPageRows, toWholeOrder } from './linked-page-order.function.js';
import type { LinkedPageViewService } from './linked-page-view.service.js';
import { readMove, readMovedOrder, renderOrderList } from './order-list.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

const { order: words } = componentWords;

/** Puts the list of the status hub in order (F50, hub design H3.4), as `ComponentOrderScreenService` does the components. */
export class LinkedPageOrderScreenService {
  /**
   * @param tools - what the screens of the status hub work with.
   * @param views - reads the list again.
   */
  constructor(
    private readonly tools: ILinkedPageScreenTools,
    private readonly views: LinkedPageViewService,
  ) {}

  /**
   * Draws the screen: the page with its groups, then each group.
   *
   * @param view - the list as it is.
   * @param moved - the row that was moved last; the keyboard goes on from its button.
   * @param setback - why the last move was not made.
   * @returns the answer.
   */
  showOrder(
    view: ILinkedPageScreenView,
    moved: IMovedRow | null,
    setback: Pick<IChangeSetback, 'title' | 'text'> | null = null,
  ): Response {
    const drawn = this.renderLists(view, moved).filter((list) => list !== null);
    const message = setback === null ? '' : renderMessage({ tone: 'ask', ...setback });
    const hint = drawn.length === 0 ? words.nothingToOrder : words.explanation;
    const screen = {
      title: words.title,
      back: { path: linkedPageListPath, label: linkedPageWords.list.title },
      menuPath: linkedPageListPath,
      member: view.member,
      actions: safeHtml`<a class="button button-secondary" href="${linkedPageListPath}">${words.done}</a>`,
      content: safeHtml`${message}<div class="stack"><p class="small muted">${hint}<span class="drag-hint" hidden>${words.dragHint}</span></p>
${drawn}</div>`,
    };
    return this.tools.pages.toResponse(view.page, screen, setback === null ? 200 : 409);
  }

  /**
   * Moves the row a form asks for.
   *
   * @param request - the request, for the person's zone.
   * @param form - its form, with the order the person was looking at.
   * @param view - the list as it is.
   * @returns the way back to the screen; or the screen as it is now, when somebody else changed the list.
   */
  async moveRow(request: Request, form: FormData, view: ILinkedPageScreenView): Promise<Response> {
    const { changeForms, content, pages } = this.tools;
    const { lines, member, page } = view;
    const move = readMove(form);
    const { direction, id } = move;
    const groupOf = readText(form, 'groupOf');
    const groupLine = groupOf === '' ? null : this.views.requireLine(view, groupOf);
    const order = toWholeOrder(lines, groupLine, readMovedOrder(form, move));
    const change = changeForms.readRequest(form, page, member, `${direction}-${id}`);
    try {
      await content.linkedPages.order(change, order);
    } catch (error) {
      const title = await this.describeSetback(error, member);
      const viewNow = await this.views.readView(request, member);
      const name = lines.find((line) => line.id === id)?.name ?? '';
      return this.showOrder(viewNow, null, { title, text: words.notMoved(name) });
    }
    return pages.toRedirect(linkedPageListPath, { view: 'order', moved: id, by: direction });
  }

  /** @returns why the move was not made. A line that was removed in the meantime is a reason too. */
  private async describeSetback(error: unknown, member: ISignedInMember): Promise<string> {
    if (error instanceof ChangeRefusedException && error.refusal === ChangeRefusal.orderOutdated) {
      return words.outdated;
    }
    return (await this.tools.setbacks.describe(error, words.subject, member)).title;
  }

  private renderLists(
    view: ILinkedPageScreenView,
    moved: IMovedRow | null,
  ): ReadonlyArray<SafeHtml | null> {
    const path = linkedPageListPath;
    const pageRows = listPageRows(view.lines).flatMap(toRow);
    const page = { path, title: words.page, fields: { groupOf: '' }, rows: pageRows };
    const groups = arrangeLinkedPages(view.lines).flatMap(({ groupName, lines }) => {
      if (groupName === null) return [];
      const rows = lines.map(({ id, name }) => ({ id, name, note: '' }));
      return [{ path, title: groupName, fields: { groupOf: lines[0]?.id ?? '' }, rows }];
    });
    return [page, ...groups].map((list) => renderOrderList(this.tools, view, list, moved));
  }
}

/** @returns a group, or a line without one, as a row of the page. */
function toRow({ groupName, lines }: ILinkedPageGroup): IOrderedRow[] {
  const [first] = lines;
  if (first === undefined) return [];
  const { id, name } = first;
  return groupName === null
    ? [{ id, name, note: '' }]
    : [{ id, name: groupName, note: linkedPageWords.list.count(lines.length) }];
}

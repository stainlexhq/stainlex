import type { IContentRequest } from '@stainlex/status';

import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type {
  ILinkedPageFault,
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { renderMessage } from './admin-message.function.js';
import { checkComponentTexts } from './check-component-texts.function.js';
import { createScreenRoutes } from './component-routes.function.js';
import type { LinkedPageAddService } from './linked-page-add.service.js';
import { linkedPageListPath } from './linked-page-facts.function.js';
import type { LinkedPageListContentService } from './linked-page-list-content.service.js';
import type { LinkedPageOrderScreenService } from './linked-page-order-screen.service.js';
import type { LinkedPageViewService } from './linked-page-view.service.js';
import { isOrderForm } from './order-list.function.js';
import type { SafeHtml } from './safe-html.function.js';
import { readOptionalText, readText } from './sent-form.function.js';

const { list: words } = linkedPageWords;

/** What the forms of the list lead to. */
interface ILinkedPageListParts {
  /** Shows what was pasted, and adds it. */
  additions: LinkedPageAddService;
  /** Puts the list in order. */
  orderScreen: LinkedPageOrderScreenService;
}

/** What the screen shows besides the list. */
interface IListBody {
  /** What the last action did, or why it did nothing. */
  message?: SafeHtml | string;
  /** What is wrong with a form that was just sent. */
  fault?: ILinkedPageFault;
  /** The line whose group gets another name. */
  renamedLineId?: string | null;
}

/** The screen "Status hub" (F50, hub design H3.4, screen 13): the list, its title, and the box to paste addresses into. */
export class LinkedPageListScreenService {
  /**
   * @param tools - what the screens of the status hub work with.
   * @param views - reads the list.
   * @param content - draws the list.
   * @param others - shows what was pasted and adds it, and puts the list in order.
   */
  constructor(
    private readonly tools: ILinkedPageScreenTools,
    private readonly views: LinkedPageViewService,
    private readonly content: LinkedPageListContentService,
    private readonly others: ILinkedPageListParts,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    return createScreenRoutes(
      linkedPageListPath,
      (request, context) => this.show(request, context),
      (request, context) => this.change(request, context),
    );
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const view = await this.views.readView(request, member);
    const { searchParams } = new URL(request.url);
    if (view.isEditor && searchParams.get('view') === 'order') {
      const [id, direction] = [searchParams.get('moved'), searchParams.get('by')];
      const moved = id === null || direction === null ? null : { id, direction };
      return this.others.orderScreen.showOrder(view, moved);
    }
    const renamedLineId = view.isEditor ? searchParams.get('rename') : null;
    return this.showList(view, { message: renderDone(searchParams), renamedLineId });
  }

  /** Does what the pressed button says. */
  private async change(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const view = await this.views.readView(request, member);
    if (isOrderForm(form)) return this.others.orderScreen.moveRow(request, form, view);
    switch (readText(form, 'action')) {
      case 'lookUp':
        return this.lookUp(form, view);
      case 'add':
        return this.others.additions.add(request, form, view);
      case 'title':
        return this.saveTitle(request, form, view);
      case 'renameGroup':
        return this.renameGroup(request, form, view);
      default:
        throw new RequestRefusedException(400);
    }
  }

  /** Looks up the pasted addresses, and shows what was found; or the list again, when there is nothing to look up. */
  private async lookUp(form: FormData, view: ILinkedPageScreenView): Promise<Response> {
    const value = readText(form, 'addresses');
    const addresses = readAddresses(value);
    if (addresses.length === 0) return this.showFault(view, value, words.noAddress);
    if (addresses.length > linkedPageReading.lookedUpAtMost) {
      return this.showFault(view, value, words.tooManyAddresses(addresses.length));
    }
    const takenUrls = new Set(view.lines.map(({ url }) => url));
    const found = await this.tools.lookUps.lookUp(addresses, { pageId: view.page.id, takenUrls });
    return found === null
      ? this.showFault(view, value, words.busy)
      : this.others.additions.showFound(view, found);
  }

  private showFault(view: ILinkedPageScreenView, value: string, error: string): Promise<Response> {
    return this.showList(view, { fault: { action: 'lookUp', value, error } });
  }

  /** Saves what readers see above the list; an empty one gives it its usual title. */
  private saveTitle(
    request: Request,
    form: FormData,
    view: ILinkedPageScreenView,
  ): Promise<Response> {
    const linkedPagesTitle = readOptionalText(form, 'title');
    const value = linkedPagesTitle ?? '';
    const error = value === '' ? undefined : checkComponentTexts(value).get('name');
    const fault = { action: 'title', value } as const;
    if (error !== undefined) return this.showList(view, { fault: { ...fault, error } });
    return this.save(request, view, { fault }, () =>
      this.tools.content.pageSettings.change(this.readChange(form, view), { linkedPagesTitle }),
    );
  }

  /** Gives a group another name. */
  private renameGroup(
    request: Request,
    form: FormData,
    view: ILinkedPageScreenView,
  ): Promise<Response> {
    const { groupName, id } = this.views.requireLine(view, readText(form, 'groupOf'));
    if (groupName === null) throw new RequestRefusedException(404);
    const value = readText(form, 'groupName');
    const error = checkComponentTexts(value).get('name');
    const fault = { action: 'renameGroup', value } as const;
    if (error !== undefined) {
      return this.showList(view, { fault: { ...fault, error }, renamedLineId: id });
    }
    return this.save(request, view, { fault, renamedLineId: id }, () =>
      this.tools.content.linkedPages.renameGroup(this.readChange(form, view), groupName, value),
    );
  }

  private readChange(form: FormData, { member, page }: ILinkedPageScreenView): IContentRequest {
    return this.tools.changeForms.readRequest(form, page, member);
  }

  /** Makes a change; or shows what was typed beside the list as it is now, when something else came first. */
  private async save(
    request: Request,
    { member }: ILinkedPageScreenView,
    body: IListBody,
    write: () => Promise<unknown>,
  ): Promise<Response> {
    try {
      await write();
    } catch (error) {
      const { title } = await this.tools.setbacks.describe(error, words.theList, member);
      const message = renderMessage({ tone: 'ask', title, text: words.saveAgain });
      const view = await this.views.readView(request, member);
      return this.showList(view, { ...body, message });
    }
    return this.tools.pages.toRedirect(linkedPageListPath, { done: 'saved' });
  }

  /** @returns the list; 422 or 409 when it answers a form that did nothing. */
  private async showList(
    view: ILinkedPageScreenView,
    { fault, message = '', renamedLineId = null }: IListBody,
  ): Promise<Response> {
    const { linkedPagesTitle } = await this.tools.content.pageSettings.read(view.page.id);
    const state = { title: linkedPagesTitle ?? '', fault: fault ?? null, renamedLineId };
    const screen = {
      title: words.title,
      menuPath: linkedPageListPath,
      member: view.member,
      actions: this.content.renderOrderLink(view),
      message,
      content: this.content.renderContent(view, state),
    };
    const faultStatus = fault?.error === undefined ? 409 : 422;
    return this.tools.pages.toResponse(view.page, screen, fault === undefined ? 200 : faultStatus);
  }
}

/** @returns the addresses of a pasted text, one on each line; one that stands there twice counts once. */
function readAddresses(text: string): readonly string[] {
  const lines = text.split(/\r\n|\r|\n/).map((line) => line.trim());
  return [...new Set(lines.filter((line) => line !== ''))];
}

/** @returns what the last action did; nothing for an address somebody made up. */
function renderDone(searchParams: URLSearchParams): SafeHtml | string {
  const count = Number(searchParams.get('count'));
  const isCount = Number.isInteger(count) && count > 0 && count <= linkedPageReading.lookedUpAtMost;
  const done = searchParams.get('done');
  if (done === 'added' && isCount) {
    return renderMessage({ tone: 'done', title: words.added, text: words.addedText(count) });
  }
  if (done === 'removed') {
    const { removed: title, removedText: text } = linkedPageWords.one;
    return renderMessage({ tone: 'done', title, text });
  }
  return done === 'saved'
    ? renderMessage({ tone: 'done', title: words.saved, text: words.soon })
    : '';
}

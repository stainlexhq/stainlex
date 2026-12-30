import { ChangeRefusal, ChangeRefusedException, type ILinkedPageRead } from '@stainlex/status';

import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IFoundLinkedPage, IFoundRow, ISentRow } from '../interfaces/i-found-linked-page.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import { renderMessage } from './admin-message.function.js';
import { checkComponentTexts } from './check-component-texts.function.js';
import { linkedPageListPath } from './linked-page-facts.function.js';
import type { LinkedPageFoundContentService } from './linked-page-found-content.service.js';
import { toLinkedPageReadWrite } from './linked-page-read-write.function.js';
import type { LinkedPageViewService } from './linked-page-view.service.js';
import { readText } from './sent-form.function.js';

const { found: words, list: listWords } = linkedPageWords;

/** What the screen says when nothing was added. */
interface IAddSetback {
  /** The news. */
  title: string;
  /** What to do. */
  text: string;
  /** The HTTP status. */
  status: 409 | 422;
}

/** Shows the pages that were pasted, and adds them (F50, hub design H7). */
export class LinkedPageAddService {
  /**
   * @param tools - what the screens of the status hub work with.
   * @param views - reads the list again.
   * @param content - draws what was found.
   */
  constructor(
    private readonly tools: ILinkedPageScreenTools,
    private readonly views: LinkedPageViewService,
    private readonly content: LinkedPageFoundContentService,
  ) {}

  /**
   * Shows what a look-up found. Nothing is saved yet.
   *
   * @param view - the list as it is.
   * @param found - what was found.
   * @returns the screen.
   */
  showFound(view: ILinkedPageScreenView, found: readonly IFoundLinkedPage[]): Response {
    const groupName = findLastGroup(view);
    const rows = found.map((one) => ({
      ...{ found: one, groupName, isLinkOnly: false },
      name: hasState(one) ? one.name : null,
    }));
    return this.showRows(view, rows, null);
  }

  /**
   * Adds the pages of a sent form, each with its state. What the form says of them is not believed: they are asked again.
   *
   * @param request - the request, for the person's zone.
   * @param form - its form.
   * @param view - the list as it is.
   * @returns the way back to the list; or the same screen once more, when something cannot be added. Then nothing is.
   */
  async add(request: Request, form: FormData, view: ILinkedPageScreenView): Promise<Response> {
    const change = this.tools.changeForms.readRequest(form, view.page, view.member);
    const sent = readSentRows(form);
    const addresses = sent.map(({ typedUrl }) => typedUrl);
    // Whether one is on the list already is decided when they are written, so that a form sent twice counts once.
    const limits = { pageId: view.page.id, takenUrls: new Set<string>() };
    const found = await this.tools.lookUps.lookUp(addresses, limits);
    if (found === null) return this.showBusy(view, sent);
    const rows = sent.map((row, place) => toRow(row, found[place]));
    const chosen = rows.filter(isChosen);
    const setback = findSetback(chosen);
    if (setback !== null) return this.showRows(view, rows.map(toOffer), setback);
    try {
      await this.tools.content.linkedPages.add(change, chosen.map(toEntry));
    } catch (error) {
      return this.showUnsaved(error, request, view, rows);
    }
    await this.keepStates(view.page.id, chosen);
    return this.tools.pages.toRedirect(linkedPageListPath, {
      done: 'added',
      count: String(chosen.length),
    });
  }

  /** Keeps what each page said just now, so that readers see its state at once and not after the next minute's reading. */
  private async keepStates(pageId: string, chosen: readonly IFoundRow[]): Promise<void> {
    const lines = await this.tools.content.linkedPages.list(pageId);
    const read: ILinkedPageRead | undefined = undefined;
    const statements = chosen.flatMap(({ found: { answer, triedAtMs, url }, isLinkOnly }) => {
      const line = lines.find((candidate) => candidate.url === url);
      return line === undefined || answer === null || isLinkOnly
        ? []
        : [toLinkedPageReadWrite({ line, read, answer, triedAtMs })];
    });
    if (statements.length > 0) await this.tools.store.outsideWrites.write(statements);
  }

  /** @returns the screen once more, when the list cannot take the pages, or something else came first. */
  private async showUnsaved(
    error: unknown,
    request: Request,
    { member }: ILinkedPageScreenView,
    rows: readonly IFoundRow[],
  ): Promise<Response> {
    const setback = await this.describeSetback(error, member);
    const view = await this.views.readView(request, member);
    const takenUrls = new Set(view.lines.map(({ url }) => url));
    const marked = rows.map((row) =>
      takenUrls.has(row.found.url)
        ? { ...row, found: { ...row.found, refusal: words.refusals.taken } }
        : row,
    );
    return this.showRows(view, marked, setback);
  }

  private async describeSetback(
    error: unknown,
    member: ILinkedPageScreenView['member'],
  ): Promise<IAddSetback> {
    if (error instanceof ChangeRefusedException) {
      if (error.refusal === ChangeRefusal.linkedPagesTooMany) {
        return { title: words.notAdded, text: words.listFull, status: 422 };
      }
      if (error.refusal === ChangeRefusal.linkedAddressTaken) {
        return { title: words.notAdded, text: words.lookAgain, status: 409 };
      }
    }
    const { title } = await this.tools.setbacks.describe(error, listWords.theList, member);
    return { title, text: words.lookAgain, status: 409 };
  }

  /** @returns the form as it was sent, for a moment in which the pages cannot be asked. */
  private showBusy(view: ILinkedPageScreenView, sent: readonly ISentRow[]): Response {
    const rows = sent.map((row) => toRow(row, undefined));
    return this.showRows(view, rows, { title: words.notAdded, text: listWords.busy, status: 409 });
  }

  private showRows(
    view: ILinkedPageScreenView,
    rows: readonly IFoundRow[],
    setback: IAddSetback | null,
  ): Response {
    const screen = {
      title: this.content.toTitle(rows),
      back: { path: linkedPageListPath, label: listWords.title },
      menuPath: linkedPageListPath,
      member: view.member,
      actions: null,
      message: setback === null ? '' : renderMessage({ tone: 'ask', ...setback }),
      content: this.content.renderContent(view, rows),
    };
    return this.tools.pages.toResponse(view.page, screen, setback?.status ?? 200);
  }
}

/** @returns whether a page gave a state. */
function hasState({ answer }: IFoundLinkedPage): boolean {
  return answer !== null && answer.state !== null;
}

/** @returns the group that was given last, since the next pages often belong to it; empty when there is none. */
function findLastGroup({ lines }: ILinkedPageScreenView): string {
  const grouped = lines.filter(({ groupName }) => groupName !== null);
  const [newest] = grouped.toSorted((a, b) =>
    b.createdAt === a.createdAt ? b.position - a.position : b.createdAt - a.createdAt,
  );
  return newest?.groupName ?? '';
}

/** @returns the addresses of a sent form with what stands in their fields; rejects with 400 for a form that is not ours. */
function readSentRows(form: FormData): readonly ISentRow[] {
  const addresses = form.getAll('address').filter((value) => typeof value === 'string');
  if (addresses.length === 0 || addresses.length > linkedPageReading.lookedUpAtMost) {
    throw new RequestRefusedException(400);
  }
  return addresses.map((typedUrl, place) => ({
    typedUrl,
    name: form.has(`name-${String(place)}`) ? readText(form, `name-${String(place)}`) : null,
    groupName: readText(form, `group-${String(place)}`),
    isLinkOnly: form.has(`link-${String(place)}`),
  }));
}

/** @returns an address of the form with what was found just now, and what does not fit. */
function toRow({ typedUrl, ...typed }: ISentRow, found: IFoundLinkedPage | undefined): IFoundRow {
  const nameError = typed.name === null ? undefined : checkComponentTexts(typed.name).get('name');
  const groupError =
    typed.groupName === '' ? undefined : checkComponentTexts(typed.groupName).get('name');
  return {
    ...typed,
    found: found ?? {
      ...{ typedUrl, url: typedUrl, name: typedUrl, answer: null, triedAtMs: 0, refusal: null },
    },
    ...(nameError === undefined ? {} : { nameError }),
    ...(groupError === undefined ? {} : { groupError }),
  };
}

/** @returns whether the person wants a page: one with a state that they left there, or one ticked as a link. */
function isChosen({ isLinkOnly, name }: IFoundRow): boolean {
  return isLinkOnly || name !== null;
}

/** @returns why the chosen pages cannot be added as they are; `null` when they can. */
function findSetback(chosen: readonly IFoundRow[]): IAddSetback | null {
  if (chosen.length === 0) {
    return { title: words.notAdded, text: words.nothingChosen, status: 422 };
  }
  const isFaulty = chosen.some(
    ({ found, groupError, isLinkOnly, nameError }) =>
      found.refusal !== null ||
      nameError !== undefined ||
      groupError !== undefined ||
      (!isLinkOnly && !hasState(found)),
  );
  return isFaulty ? { title: words.notAdded, text: words.lookAgain, status: 422 } : null;
}

/** @returns a page that has stopped giving its state as the offer of a link; every other one as it is. */
function toOffer(row: IFoundRow): IFoundRow {
  return hasState(row.found) ? row : { ...row, name: null };
}

/** @returns a page as the list takes it. A link has the page's own name, as nobody was asked for one. */
function toEntry({
  found,
  groupName,
  isLinkOnly,
  name,
}: IFoundRow): Parameters<ILinkedPageScreenTools['content']['linkedPages']['add']>[1][number] {
  return {
    name: name ?? found.name,
    url: isLinkOnly ? found.typedUrl : found.url,
    groupName: groupName === '' ? null : groupName,
    isRead: !isLinkOnly,
  };
}

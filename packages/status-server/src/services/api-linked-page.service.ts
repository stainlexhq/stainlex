import {
  ChangeTargetKind,
  type IContentRequest,
  type ILinkedPage,
  type ILinkedPageFields,
  LinkedPageStateService,
  toApiV2LinkedStatus,
  toLinkedPageAddress,
} from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiFoundPage, IApiLinkedPage } from '../interfaces/i-api-linked-page.js';
import type { IApiLinkedPageTools } from '../interfaces/i-api-linked-page-tools.js';
import type { IFoundLinkedPage } from '../interfaces/i-found-linked-page.js';
import {
  readApiIds,
  readApiNumber,
  readApiObject,
  readApiSwitch,
  readApiText,
} from './api-body.function.js';
import { createApiRefusal, createDeletedSinceRefusal } from './api-refusal.function.js';
import { toApiTime } from './api-time.function.js';

const { found: foundWords, list: listWords } = linkedPageWords;

/** What a call sets of a page of the hub, and where it puts it. */
interface ILinkedPageBody extends Partial<ILinkedPageFields> {
  position: number | undefined;
}

/**
 * The calls for the status hub (F50, hub design H3.4). Statuspage has none, so names and shapes are ours, in the manner of
 * its calls for components.
 */
export class ApiLinkedPageService {
  private readonly states: LinkedPageStateService;

  /** @param tools - asks the pages, and reads and changes the list. */
  constructor(private readonly tools: IApiLinkedPageTools) {
    this.states = new LinkedPageStateService(tools.clock);
  }

  /** @returns the calls, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    const all = { path: '/linked-pages', resource: ChangeTargetKind.linkedPage };
    const one = { ...all, path: '/linked-pages/<id>' };
    const preview = { ...all, path: '/linked-pages/preview' };
    const { read, write } = RouteScope;
    return [
      { method: 'GET', ...all, scope: read, answer: (call) => this.list(call) },
      { method: 'POST', ...all, scope: write, answer: (call) => this.create(call) },
      // It writes nothing, but it makes the server call an address, which a read key may not.
      { method: 'POST', ...preview, scope: write, answer: (call) => this.preview(call) },
      { method: 'GET', ...one, scope: read, answer: (call) => this.get(call) },
      { method: 'PATCH', ...one, scope: write, answer: (call) => this.change(call) },
      { method: 'PUT', ...one, scope: write, answer: (call) => this.change(call) },
      { method: 'DELETE', ...one, scope: write, answer: (call) => this.delete(call) },
    ];
  }

  private async list({ pageId, query }: IApiCall): Promise<Response> {
    return this.tools.lists.answerPage(await this.readAll(pageId), query);
  }

  private async get({ pageId, parameters }: IApiCall): Promise<Response> {
    const page = await this.find(pageId, parameters.get('id'));
    if (page === undefined) throw new RequestRefusedException(404);
    return Response.json(page);
  }

  /** Looks some addresses up, and saves nothing. */
  private async preview({ body, pageId }: IApiCall): Promise<Response> {
    const { lookedUpAtMost } = linkedPageReading;
    const addresses = readApiIds(body, 'addresses', 'a list of addresses') ?? [];
    if (addresses.length === 0 || addresses.length > lookedUpAtMost) {
      throw createApiRefusal(422, `Send 1 to ${String(lookedUpAtMost)} \`addresses\`.`);
    }
    const lines = await this.tools.linkedPages.list(pageId);
    const takenUrls = new Set(lines.map(({ url }) => url));
    const found = await this.lookUp(addresses, pageId, takenUrls);
    return Response.json({ linked_pages: found.map(toFoundPage) });
  }

  private async create({ body, pageId, request }: IApiCall): Promise<Response> {
    const { groupName, isRead = true, name, position, url } = this.readFields(body);
    if (url === undefined) {
      throw createApiRefusal(422, 'Nothing was saved, because `url` is missing.');
    }
    const found = await this.findPage(url, isRead, name, pageId);
    const record = await this.tools.additions.add(request, [
      { found, name: name ?? null, groupName: groupName ?? '', isLinkOnly: !isRead },
    ]);
    const id = record?.target.id ?? '';
    await this.move(request, id, position);
    return Response.json(await this.readWritten(pageId, id), { status: 201 });
  }

  private async change({ body, pageId, parameters, request }: IApiCall): Promise<Response> {
    const id = parameters.get('id') ?? '';
    const { position, ...fields } = this.readFields(body);
    await this.tools.linkedPages.change(request, id, fields);
    await this.move(request, id, position);
    return Response.json(await this.readWritten(pageId, id));
  }

  private async delete({ parameters, request }: IApiCall): Promise<Response> {
    await this.tools.linkedPages.remove(request, parameters.get('id') ?? '');
    return new Response(null, { status: 204 });
  }

  /** Reads what a call sets. A host of our own is refused here, because the list itself does not know them. */
  private readFields(body: IApiCall['body']): ILinkedPageBody {
    const part = readApiObject(body, 'linked_page');
    const name = readApiText(part, 'name', componentTextLimits.name);
    const typedUrl = readApiText(part, 'url');
    const url = typedUrl === undefined ? undefined : toLinkedPageAddress(typedUrl ?? '');
    const refusal = url === undefined ? null : this.tools.lookUps.findOwnHostRefusal(url);
    if (refusal !== null) throw createApiRefusal(422, `Nothing was saved. ${refusal}`);
    return {
      ...(name === undefined ? {} : { name: name ?? '' }),
      ...(url === undefined ? {} : { url }),
      groupName: readApiText(part, 'group', componentTextLimits.name),
      isRead: readApiSwitch(part, 'is_read'),
      position: readApiNumber(part, 'position'),
    };
  }

  /** Asks a page for its state and its name; a link that has a name already is not asked. */
  private async findPage(
    url: string,
    isRead: boolean,
    name: string | undefined,
    pageId: string,
  ): Promise<IFoundLinkedPage> {
    if (!isRead && name !== undefined) {
      return { typedUrl: url, url, name, answer: null, triedAtMs: 0, refusal: null };
    }
    // Whether it is on the list already is decided when it is written, so that a call sent again counts once.
    const [found] = await this.lookUp([url], pageId, new Set());
    if (found === undefined) throw new RequestRefusedException(500);
    assertAddable(found, isRead);
    return found;
  }

  private async lookUp(
    addresses: readonly string[],
    pageId: string,
    takenUrls: ReadonlySet<string>,
  ): Promise<readonly IFoundLinkedPage[]> {
    const found = await this.tools.lookUps.lookUp(addresses, { pageId, takenUrls });
    if (found === null) {
      throw createApiRefusal(429, listWords.busy, new Map([['Retry-After', '2']]));
    }
    return found;
  }

  /** Puts a page in another place of the whole list. It is a change of its own, with an id that follows from the call's. */
  private async move(
    request: IContentRequest,
    id: string,
    position: number | undefined,
  ): Promise<void> {
    if (position === undefined) return;
    const { change } = request;
    const lines = await this.tools.linkedPages.list(change.pageId);
    const ids = lines.map((line) => line.id).filter((one) => one !== id);
    const order = ids.toSpliced(position, 0, id);
    await this.tools.linkedPages.order(
      { ...request, change: { ...change, id: `${change.id}-position` } },
      order,
    );
  }

  /** @returns a page that was written, by this call or by an earlier one with the same `Idempotency-Key`. */
  private async readWritten(pageId: string, id: string): Promise<IApiLinkedPage> {
    const page = await this.find(pageId, id);
    if (page === undefined) throw createDeletedSinceRefusal('linked page');
    return page;
  }

  private async find(pageId: string, id: string | undefined): Promise<IApiLinkedPage | undefined> {
    return (await this.readAll(pageId)).find((page) => page.id === id);
  }

  /** @returns the pages in the order of the list. */
  private async readAll(pageId: string): Promise<IApiLinkedPage[]> {
    const { linkedPages } = this.tools;
    const [lines, reads] = await Promise.all([
      linkedPages.list(pageId),
      linkedPages.listReads(pageId),
    ]);
    const readById = new Map(reads.map((read) => [read.linkedPageId, read]));
    return lines.map((line: ILinkedPage, position) => {
      const read = readById.get(line.id);
      const { sinceMs, state } = this.states.resolve(line.isRead, read);
      return {
        ...{ id: line.id, page_id: pageId, name: line.name, url: line.url },
        ...{ group: line.groupName, position, is_read: line.isRead },
        status: toApiV2LinkedStatus(state),
        since: sinceMs === null ? null : toApiTime(sinceMs),
        problem: line.isRead ? (read?.problem ?? null) : null,
        ...{ created_at: toApiTime(line.createdAt), updated_at: toApiTime(line.updatedAt) },
      };
    });
  }
}

/** Refuses a page that cannot be on the list, and one that is to be read and gives no state. */
function assertAddable({ answer, refusal }: IFoundLinkedPage, isRead: boolean): void {
  if (refusal !== null) throw createApiRefusal(422, `Nothing was saved. ${refusal}`);
  const problem = answer?.problem ?? null;
  if (!isRead || problem === null) return;
  throw createApiRefusal(
    422,
    `Nothing was saved. ${problem} To add it as a link without a state, send \`is_read\` as false.`,
  );
}

/** @returns what a look-up found, in the names of the API. */
function toFoundPage({ answer, name, refusal, typedUrl, url }: IFoundLinkedPage): IApiFoundPage {
  return {
    address: typedUrl,
    url: refusal === foundWords.refusals.unusable ? null : url,
    name,
    status: toApiV2LinkedStatus(answer?.state ?? null),
    problem: answer?.problem ?? null,
    refusal,
  };
}

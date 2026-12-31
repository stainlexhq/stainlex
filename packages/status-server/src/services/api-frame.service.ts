import { ChangeActorKind, createStatusId, type IStatusReader } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import { apiRules } from '../constants/api-rules.constant.js';
import { publishingProblemWords as words } from '../constants/publishing-problem-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type { IApiRouteContext } from '../interfaces/i-route-context.js';
import type { IApiRoute } from '../interfaces/i-route.js';
import { isJsonObject } from './api-body.function.js';
import { readApiForm } from './api-form-body.function.js';
import { createApiRefusal, toApiRefusal } from './api-refusal.function.js';
import { hashWithPageKey } from './hash-with-page-key.function.js';
import { readPage } from './read-page.function.js';

/** What keeps readers from getting what is saved. */
interface IPublishingNoteRow {
  behindSince: number | null;
  restoredAt: number | null;
  failingSince: number | null;
}

/** What a change's id is made from. */
interface IChangeIdSourceRow {
  suppressionKey: string;
  /** Whether the log has the key as it was sent. */
  isKeptAsSent: 0 | 1;
}

/** Reads JSON that a stranger sent; `undefined` for what is none. */
function parseJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

/**
 * What every call of the API has in common (F50, design part 3 §12 and appendix §D): it finds the page, reads the body and
 * the `Idempotency-Key`, turns what goes wrong into an answer in Statuspage's shape, and says in the answer of every change
 * when it is saved and not published.
 *
 * @remarks
 * The key, its scope and its limit are checked before, by the guard and the handler, from the line of the route table.
 */
export class ApiFrameService {
  /**
   * @param reader - reads which page this is.
   * @param random - for the id of a change whose call brings none.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly random: IRandom,
  ) {}

  /**
   * Makes the line of the route table for a call.
   *
   * @param line - the call as its resource describes it.
   * @returns the route, under `/v1/pages/{page_id}`.
   */
  buildRoute({ method, path, scope, resource, answer }: IApiCallLine): IApiRoute {
    return {
      method,
      path: `/v1/pages/<pageId>${path}`,
      role: 'apiKey',
      limit: RouteLimit.api,
      scope,
      handle: async (request, context): Promise<Response> => {
        try {
          const response = await answer(await this.readCall(request, context));
          const isChange = method !== 'GET' && scope !== RouteScope.read;
          return isChange ? await this.addProblem(response) : response;
        } catch (error) {
          throw toApiRefusal(error, resource);
        }
      },
    };
  }

  /**
   * Says in the answer of a change when readers will not get it. A change that has no answer says so in a header: what is gone has
   * no body, as at Statuspage.
   */
  private async addProblem(response: Response): Promise<Response> {
    const problem = await this.findProblem();
    const { status } = response;
    if (response.body === null) {
      const headers = problem === null ? {} : { [apiRules.problemHeader]: problem };
      return new Response(null, { status, headers });
    }
    const answer = (await response.json()) as IJsonObject;
    return Response.json({ ...answer, publishing_problem: problem }, { status });
  }

  /** @returns why readers do not get what was saved now, and what helps; `null` when nothing is known to be in the way. */
  private async findProblem(): Promise<string | null> {
    const [note] = await this.reader.readAll<IPublishingNoteRow>({
      sql: 'SELECT behindSince, restoredAt, failingSince FROM publication LIMIT 1',
      values: [],
    });
    if (note === undefined) return null;
    if (note.behindSince !== null) return words.behind;
    if (note.restoredAt !== null) return words.restored;
    return note.failingSince === null ? null : words.failing;
  }

  /** @returns the call; rejects with 404 for a page that is not this one. */
  private async readCall(
    request: Request,
    { parameters, apiKey }: IApiRouteContext,
  ): Promise<IApiCall> {
    const page = await readPage(this.reader);
    const pageId = parameters.get('pageId') ?? '';
    if (page === null || ![page.id, apiRules.ownPageId].includes(pageId)) {
      throw new RequestRefusedException(404);
    }
    const actor = { kind: ChangeActorKind.token, id: apiKey.id };
    return {
      pageId: page.id,
      parameters,
      query: new URL(request.url).searchParams,
      body: await this.readBody(request),
      headers: request.headers,
      request: {
        seenRevision: null,
        change: { id: await this.readChangeId(request), pageId: page.id, actor },
      },
    };
  }

  /** @returns the object of the call, the same for JSON and for a form. */
  private async readBody(request: Request): Promise<IJsonObject> {
    const text = await request.text();
    if (text === '') {
      return {};
    }
    const type = request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
    if (type === 'application/x-www-form-urlencoded') {
      return readApiForm(text);
    }
    if (type !== 'application/json') {
      throw createApiRefusal(
        400,
        'Send the body as JSON, with the header "Content-Type: application/json", or as a form, with "Content-Type: application/x-www-form-urlencoded".',
      );
    }
    const body = parseJson(text);
    if (!isJsonObject(body)) {
      throw createApiRefusal(400, 'The body is not a JSON object.');
    }
    return body;
  }

  /**
   * @returns the id of the change. A repeated one gives the first result through the rule for every write (F50, design part
   *   1 §4.2), also when both calls come at once. A script may take somebody's address for a key, so the log gets a keyed hash. A
   *   key that 0.5.0 kept as it was sent stays the id, or a repeat after the upgrade would make its change twice.
   */
  private async readChangeId({ headers }: Request): Promise<string> {
    const key = headers.get('Idempotency-Key');
    if (key === null) {
      return createStatusId(this.random);
    }
    if (!apiRules.idempotencyKeyPattern.test(key)) {
      throw createApiRefusal(400, 'An Idempotency-Key has 1 to 255 characters, all of them ASCII.');
    }
    const [source] = await this.reader.readAll<IChangeIdSourceRow>({
      sql: `SELECT suppressionKey, EXISTS (SELECT 1 FROM change WHERE id = ?1) AS isKeptAsSent
  FROM page ORDER BY id LIMIT 1`,
      values: [key],
    });
    return source?.isKeptAsSent === 1
      ? key
      : hashWithPageKey(source?.suppressionKey ?? '', `Idempotency-Key ${key}`);
  }
}

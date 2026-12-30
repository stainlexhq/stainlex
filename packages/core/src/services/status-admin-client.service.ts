import type { IMonitorHttpExchange, IMonitorHttpRequest } from '@stainlex/monitor';
import { ModelTooNewException, parseSiteModelText, toNpxLine } from '@stainlex/status';
import {
  apiRules,
  type IApiChangeResult,
  type IApiError,
  type IApiPreview,
} from '@stainlex/status-server';

import {
  statusAdminClientRules,
  statusAdminKeyVariable,
} from '../constants/status-admin-client.constant.js';
import { StatusAdminRefusedException } from '../exceptions/status-admin-refused.exception.js';
import { StatusAdminUnreachableException } from '../exceptions/status-admin-unreachable.exception.js';
import type {
  IStatusAdminCall,
  IStatusAdminClientParts,
  IStatusAdminPage,
  IStatusAdminRequest,
} from '../interfaces/i-status-admin-client.js';
import { readAdminAddress } from './read-admin-address.function.js';

/** What the requester says of a redirect to another host, or from https to http, which it does not follow. */
const foreignRedirectPattern = /^redirect (?:to (\S+) refused|from https to http refused: (\S+))/;

/** One call, before its headers. */
interface IOutgoingCall extends Omit<IStatusAdminCall, 'method'> {
  method: string;
  timeoutMs: number;
  /** The id of the change, for a call that makes one: the same for every try. */
  changeId: string | null;
}

/** What came of a request. */
interface IAdminExchange extends IMonitorHttpExchange {
  /** The origin that the address leads to, when it leads somewhere else; else `null`. */
  redirectedTo: string | null;
}

/**
 * Calls the API of the admin for a command (F50, design part 3 §12, appendix §C).
 *
 * @remarks
 * - **A change has one id, however often it is sent.** The admin makes it once and gives the first answer again.
 * - The key is in a header and nowhere else. What the admin says is printed without it, should it ever send it back.
 * - A redirect is not followed: a `POST` would arrive as a `GET`, and its answer would look like a success.
 * - What answers and is no admin, such as the sign-in page of a proxy, counts as no answer.
 */
export class StatusAdminClientService {
  /** The address, without a slash at its end. */
  readonly adminAddress: string;

  /** The page's id; until it is known, what stands for it. */
  private pageId: string = apiRules.ownPageId;

  /**
   * @param request - which admin, and the command.
   * @param parts - make the calls.
   * @throws {StatusAdminAddressRefusedException} when it is no address of a web server.
   */
  constructor(
    private readonly request: IStatusAdminRequest,
    private readonly parts: IStatusAdminClientParts,
  ) {
    this.adminAddress = readAdminAddress(request.adminAddress);
  }

  /**
   * Reads the page as the admin has it, whether it is published yet or not.
   *
   * @returns the page.
   * @throws {ModelTooNewException} when the admin runs a newer stainlex whose page this one cannot read.
   */
  async readPage(): Promise<IStatusAdminPage> {
    const { callTimeoutMs } = statusAdminClientRules;
    const { generator, model, page_id } = await this.readPreview('?files=false', callTimeoutMs);
    this.pageId = page_id;
    try {
      const text = JSON.stringify(model);
      return { pageId: page_id, model: parseSiteModelText(text, this.parts.isSiteModel) };
    } catch (error) {
      if (!(error instanceof ModelTooNewException)) throw error;
      const line = toNpxLine(generator, this.request.commandArguments);
      throw new ModelTooNewException(error.foundVersion, error.knownVersion, generator, line);
    }
  }

  /** @returns every file of the page as it would be published now. */
  drawPage(): Promise<IApiPreview> {
    return this.readPreview('', statusAdminClientRules.previewTimeoutMs);
  }

  /**
   * Reads something from the API.
   *
   * @param path - the path after the page.
   * @returns the answer.
   */
  read<TAnswer extends object>(path: string): Promise<TAnswer> {
    const { callTimeoutMs: timeoutMs } = statusAdminClientRules;
    return this.call<TAnswer>({ method: 'GET', path, body: null, timeoutMs, changeId: null });
  }

  /**
   * Makes a change. {@link readPage} or {@link read} must have come before, which shows that the address is the right one.
   *
   * @param call - the change.
   * @param changeId - its id.
   * @returns what the admin answers: what was changed, as it is now; of what is gone only an `IApiChangeResult`.
   * @throws {StatusAdminRefusedException} when it was not made.
   * @throws {StatusAdminUnreachableException} when nobody can tell whether it was.
   */
  write<TAnswer extends object>(call: IStatusAdminCall, changeId: string): Promise<TAnswer> {
    const { callTimeoutMs: timeoutMs } = statusAdminClientRules;
    return this.call<TAnswer>({ ...call, timeoutMs, changeId });
  }

  private async readPreview(query: string, timeoutMs: number): Promise<IApiPreview> {
    const path = `/preview${query}`;
    const answer = await this.call<Partial<IApiPreview>>({
      ...{ method: 'GET', path, body: null, timeoutMs, changeId: null },
    });
    if (answer.model === undefined || answer.files === undefined)
      throw this.describeStranger(200, null);
    return answer as IApiPreview;
  }

  /** Makes a call, and gives its answer or throws what became of it. */
  private async call<TAnswer extends object>(call: IOutgoingCall): Promise<TAnswer> {
    const { body, failure, headers, redirectedTo, status } = await this.sendUntilAnswered(call);
    if (redirectedTo !== null) {
      const reason = `it sends the command on to ${redirectedTo}. If that is your admin, name it with --admin`;
      throw new StatusAdminUnreachableException(this.adminAddress, reason, false);
    }
    const isMaybeSaved = call.changeId !== null;
    if (failure !== null) {
      throw new StatusAdminUnreachableException(this.adminAddress, failure.reason, isMaybeSaved);
    }
    if (status === 204) return toChangeResult(headers) as TAnswer;
    const answer = parseObject(body);
    if (answer === null || status >= 500) throw this.describeStranger(status, call.changeId);
    if (status >= 400) throw this.refuse(status, answer);
    return answer as TAnswer;
  }

  private buildRequest(
    { body, changeId, method, path, timeoutMs }: IOutgoingCall,
    redirectListener: NonNullable<IMonitorHttpRequest['redirectListener']>,
  ): IMonitorHttpRequest {
    return {
      method,
      url: `${this.adminAddress}/v1/pages/${encodeURIComponent(this.pageId)}${path}`,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${this.parts.apiKey}`,
        ...(body === null ? {} : { 'Content-Type': 'application/json' }),
        ...(changeId === null ? {} : { 'Idempotency-Key': changeId }),
      },
      body: body === null ? null : new TextEncoder().encode(JSON.stringify(body)),
      ...{ timeoutMs, allowedHosts: [], redirectListener },
    };
  }

  /** Sends a request, again when nothing useful came back and it is worth it. */
  private async sendUntilAnswered(call: IOutgoingCall): Promise<IAdminExchange> {
    const { maxAttempts, lastAttemptAfterMs } = statusAdminClientRules;
    const { signal } = this.request;
    let redirectedTo: string | null = null;
    const request = this.buildRequest(call, {
      onRedirect: (url): never => {
        redirectedTo = new URL(url).origin;
        throw new Error('A redirect is not followed.');
      },
    });
    let spentMs = 0;
    for (let attempt = 1; ; attempt += 1) {
      const exchange = await this.parts.httpRequester.send(request, signal);
      spentMs += exchange.timeMs;
      redirectedTo ??= findForeignRedirect(exchange);
      const isOver = attempt === maxAttempts || spentMs >= lastAttemptAfterMs || signal.aborted;
      const waitMs = isOver || redirectedTo !== null ? null : resolveWait(exchange, attempt);
      if (waitMs === null) return { ...exchange, redirectedTo };
      await this.parts.timer.wait(waitMs, signal);
    }
  }

  /** @returns the refusal in the admin's words, with what helps when the key is the reason. */
  private refuse(status: number, { message }: Partial<IApiError>): StatusAdminRefusedException {
    const words =
      typeof message === 'string' ? message : `It answered with HTTP ${String(status)}.`;
    // Nothing of an answer may move the cursor of a terminal, and a key that comes back stays secret.
    const safe = words.replace(/\p{Cc}+/gu, ' ').replaceAll(this.parts.apiKey, '…');
    const hint =
      status === 401 || status === 403
        ? ` The API key is the one in ${statusAdminKeyVariable}.`
        : '';
    return new StatusAdminRefusedException(status, `${safe}${hint}`);
  }

  /** @returns what to say of an answer that no admin that works gives. */
  private describeStranger(
    status: number,
    changeId: string | null,
  ): StatusAdminUnreachableException {
    const reason =
      status >= 500
        ? `it says HTTP ${String(status)}`
        : `HTTP ${String(status)} came back, and not from the admin of a status page. Check adminUrl in status.yml, or --admin`;
    return new StatusAdminUnreachableException(this.adminAddress, reason, changeId !== null);
  }
}

/** @returns the host that an address leads to when it is another one; the requester does not go there. */
function findForeignRedirect({ failure }: IMonitorHttpExchange): string | null {
  const [, foreignHost, plainHost] = foreignRedirectPattern.exec(failure?.reason ?? '') ?? [];
  return foreignHost ?? plainHost ?? null;
}

/** @returns how long to wait before another try, in milliseconds; `null` when the answer is one to go on with. */
function resolveWait(
  { failure, headers, status }: IMonitorHttpExchange,
  attempt: number,
): number | null {
  const { longestWaitSeconds, retryDelayMs } = statusAdminClientRules;
  if (failure !== null || status >= 500) return retryDelayMs * attempt;
  const seconds = Number(headers['retry-after'] ?? NaN);
  return status === 429 && seconds <= longestWaitSeconds ? seconds * 1000 : null;
}

/** @returns what an answer without a body says beside it: why readers do not get the change. */
function toChangeResult(headers: IMonitorHttpExchange['headers']): IApiChangeResult {
  return { publishing_problem: headers[apiRules.problemHeader.toLowerCase()] ?? null };
}

/** @returns the object or the list an answer holds; `null` when it is no JSON, such as the page of a proxy. */
function parseObject(body: Uint8Array): object | null {
  try {
    const answer: unknown = JSON.parse(new TextDecoder().decode(body));
    return typeof answer === 'object' ? answer : null;
  } catch {
    return null;
  }
}

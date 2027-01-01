import { statuspageApi } from '../constants/statuspage-api.constant.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type {
  ISourceAnswer,
  ISourceApiClientParts,
} from '../interfaces/i-source-api-client-parts.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';
import { toHostAddress } from './host-address.function.js';
import { isPrivatePage } from './import-facts.function.js';
import { isEndlessList } from './list-page.function.js';
import { requireRows } from './source-answer.function.js';
import { SourceApiClient } from './source-api-client.service.js';

/** The statuses that say that a key may not see the pages of its account. */
const refusedStatuses: readonly number[] = [403, 404];

/** Finds out which pages an API key of Statuspage opens, so that nobody has to look for an id (F50, hub design H7). */
export class StatuspageAccountService {
  /** @param clientParts - what calls Statuspage. */
  constructor(
    private readonly clientParts: Pick<ISourceApiClientParts, 'clock' | 'httpRequester' | 'pause'>,
  ) {}

  /**
   * Reads the pages.
   *
   * @remarks
   * UNCONFIRMED: how this one list gives its pages (raw 18 has it not). So it is read until nothing new comes.
   *
   * @param request - the key, and what stops the reading.
   * @returns every page of the account, in Statuspage's order; what was read by then after a stop.
   * @throws {SourceUnreadableException} when the key is refused, or Statuspage cannot be read.
   */
  async listPages({
    apiKey,
    signal,
  }: Pick<ISourceApiClientParts, 'apiKey' | 'signal'>): Promise<readonly IAccountPage[]> {
    const beforeRequest = (): Promise<void> => Promise.resolve();
    const client = new SourceApiClient({
      ...{ ...this.clientParts, api: statuspageApi, apiKey, signal, beforeRequest },
    });
    const pages = new Map<string, IAccountPage>();
    for (let number = 1; ; number += 1) {
      const path = `/pages?per_page=${String(statuspageApi.pageSize)}&page=${String(number)}`;
      const answer = await client.read(path).catch(toNothingNew);
      if (refusedStatuses.includes(answer.status)) {
        throw new SourceUnreadableException(
          statuspageApi.source,
          SourceProblem.keyRefused,
          path,
          answer.status,
        );
      }
      const rows = requireRows(statuspageApi.source, path, answer).filter(
        ({ id }) => !pages.has(id),
      );
      if (rows.length === 0) return [...pages.values()];
      rows.forEach((row) => pages.set(row.id, toAccountPage(row as unknown as IStatuspagePage)));
    }
  }
}

/** @returns an empty page for a list that gives the same one again; throws for any other failure. */
function toNothingNew(error: unknown): ISourceAnswer {
  if (!isEndlessList(error)) throw error;
  return { status: 200, document: [] };
}

/** @returns what the import needs of a page: a domain of its own is where its readers go. */
function toAccountPage(page: IStatuspagePage): IAccountPage {
  const { domain, id, name, subdomain } = page;
  const own = `${subdomain}.statuspage.io`;
  const url = toHostAddress(domain ?? '') ?? toHostAddress(own);
  return { id, name, url, isPrivate: isPrivatePage(page) };
}

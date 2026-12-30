import { LeaseName, toLinkedPageAddress } from '@stainlex/status';

import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type {
  IFoundLinkedPage,
  ILinkedPageLookUpParts,
  ILookUpLimits,
} from '../interfaces/i-found-linked-page.js';
import { LinkedPageReaderService } from './linked-page-reader.service.js';
import { LinkedPageSummaryKeeperService } from './linked-page-summary-keeper.service.js';

const { refusals } = linkedPageWords.found;

/**
 * Asks the status pages that somebody pasted for their name and their state (F50, hub design H7).
 *
 * @remarks
 * It is the one place where a person makes the server call an address, so one look-up runs at a time on all servers of a
 * page. All its pages are asked at the same time: a slow one costs no more than the time of one page. What came is only
 * shown; adding asks again.
 */
export class LinkedPageLookUpService {
  /** @param parts - calls the pages, and keeps look-ups apart. */
  constructor(private readonly parts: ILinkedPageLookUpParts) {}

  /**
   * Asks some pages.
   *
   * @param typedAddresses - the addresses, as they were typed.
   * @param limits - what is refused beside our own hosts.
   * @returns what came of each, in their order; `null` when another look-up is under way.
   */
  async lookUp(
    typedAddresses: readonly string[],
    limits: ILookUpLimits,
  ): Promise<readonly IFoundLinkedPage[] | null> {
    const { leases } = this.parts;
    const lease = await leases.take(LeaseName.linkedPageLookUp);
    if (lease === null) return null;
    try {
      const found = await Promise.all(typedAddresses.map((typed) => this.ask(typed, limits)));
      return refuseRepeated(found);
    } finally {
      await leases.giveUp(lease);
    }
  }

  /**
   * Finds why an address of ours cannot be on the list, without asking it.
   *
   * @param url - the address, as `toLinkedPageAddress` gives it.
   * @returns the reason; `null` when the host is not one of ours.
   */
  findOwnHostRefusal(url: string): string | null {
    return this.parts.ownHosts.get(new URL(url).hostname) ?? null;
  }

  /** Asks one page, unless its address is refused as it is. */
  private async ask(typed: string, limits: ILookUpLimits): Promise<IFoundLinkedPage> {
    const url = tryAddress(typed);
    if (url === null) return this.refuse(typed, refusals.unusable);
    const refusal = this.findRefusal(url, limits);
    if (refusal !== null) return this.refuse(url, refusal);
    const { clock, guardedFetch } = this.parts;
    const keeper = new LinkedPageSummaryKeeperService(guardedFetch);
    const answer = await new LinkedPageReaderService(keeper, clock).read(url, undefined);
    const { id, name } = keeper.readPage();
    const reachedUrl = tryAddress(keeper.findReachedUrl(url)) ?? url;
    const isThisPage = id === limits.pageId;
    return {
      typedUrl: url,
      url: answer.state === null ? url : reachedUrl,
      name: name ?? new URL(url).hostname,
      answer,
      triedAtMs: clock.now().getTime(),
      refusal: isThisPage ? refusals.thisPage : this.findRefusal(reachedUrl, limits),
    };
  }

  private findRefusal(url: string, { takenUrls }: ILookUpLimits): string | null {
    return this.findOwnHostRefusal(url) ?? (takenUrls.has(url) ? refusals.taken : null);
  }

  /** @returns an address that is not asked. */
  private refuse(typedUrl: string, refusal: string): IFoundLinkedPage {
    const triedAtMs = this.parts.clock.now().getTime();
    return { typedUrl, url: typedUrl, name: typedUrl, answer: null, triedAtMs, refusal };
  }
}

/** @returns the address as a line has it; `null` when it is none. */
function tryAddress(typed: string): string | null {
  try {
    return toLinkedPageAddress(typed);
  } catch {
    return null;
  }
}

/** Refuses every address that leads to the same page as one before it. */
function refuseRepeated(found: readonly IFoundLinkedPage[]): readonly IFoundLinkedPage[] {
  const seen = new Set<string>();
  return found.map((one) => {
    if (one.refusal !== null) return one;
    const isRepeated = seen.has(one.url);
    seen.add(one.url);
    return isRepeated ? { ...one, refusal: refusals.twice } : one;
  });
}

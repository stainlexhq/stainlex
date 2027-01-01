import type { IDowntime } from '@stainlex/status';

import type { IDowntimeSpread, ITapTelling } from '../interfaces/i-downtime-telling.js';
import type { ITellAudience } from '../interfaces/i-tell-audience.js';
import type { ITellOffer } from '../interfaces/i-tell-offer.js';
import type { DeliveryCountService } from './delivery-count.service.js';
import type { TellChoiceService } from './tell-choice.service.js';

/** Counts who would be told of planned downtime, and decides whom each button tells (F50, design part 2 §8.2 and §8.3). */
export class DowntimeTellService {
  /**
   * @param tells - knows how many people there are.
   * @param deliveryCounts - knows what people have heard already.
   */
  constructor(
    private readonly tells: TellChoiceService,
    private readonly deliveryCounts: DeliveryCountService,
  ) {}

  /**
   * Finds how many people would be told.
   *
   * @param pageId - the page.
   * @param componentIds - the ids of the components.
   * @param toldComponentIds - of which people were told already, and are not told again; `null` leaves nobody out.
   * @returns how it stands; `null` when nobody can sign up.
   */
  findOffer(
    pageId: string,
    componentIds: readonly string[],
    toldComponentIds: readonly string[] | null,
  ): Promise<ITellOffer | null> {
    return this.tells.findOffer(pageId, componentIds, toldComponentIds);
  }

  /** @returns what a component that joins does, as `TellChoiceService` finds it. */
  findSpread(downtimeId: string): Promise<IDowntimeSpread | null> {
    return this.tells.findSpread(downtimeId);
  }

  /** @returns how many people follow what, as `TellChoiceService` finds it. */
  findAudience(pageId: string): Promise<ITellAudience | null> {
    return this.tells.findAudience(pageId);
  }

  /**
   * Finds when people were last told of a downtime, by which the clock skips its reminder.
   *
   * @param downtimeId - the downtime.
   * @returns the time, in milliseconds since 1970; `null` when they never were.
   */
  async findNewsTime(downtimeId: string): Promise<number | null> {
    return (await this.deliveryCounts.listTold(downtimeId)).at(-1)?.createdAt ?? null;
  }

  /**
   * Finds whom the buttons of one press tell. The buttons say it, and the press goes by the same.
   *
   * @param pageId - the page.
   * @param downtime - the downtime.
   * @returns it; `null` when nobody can sign up.
   */
  async findTapTelling(pageId: string, downtime: IDowntime): Promise<ITapTelling | null> {
    const offer = await this.tells.findOfferFor(pageId, downtime);
    if (offer === null) return null;
    const isOn = offer.count !== null;
    const newsMs = await this.findNewsTime(downtime.id);
    const isKnown = isOn && newsMs !== null;
    const { isTellingStart, isTellingEnd } = downtime.steps.telling;
    return {
      ...{ offer, newsMs },
      ...{ isStartTold: isOn && isTellingStart, isFinishTold: isOn && isTellingEnd },
      ...{ isExtendTold: isKnown, isCancelTold: isKnown },
    };
  }
}

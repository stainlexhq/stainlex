import type { IDowntime } from '@stainlex/status';

import type { ITapTelling } from '../interfaces/i-downtime-telling.js';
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
   * @param parts - the ids of the components, with a space between them.
   * @returns how it stands; `null` when nobody can sign up.
   */
  findOffer(pageId: string, parts: string): Promise<ITellOffer | null> {
    return this.tells.findOffer(pageId, parts === '' ? [] : parts.split(' '));
  }

  /** @returns how many people follow what, as `TellChoiceService` finds it. */
  findAudience(pageId: string): Promise<ITellAudience | null> {
    return this.tells.findAudience(pageId);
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
    const isKnown = isOn && (await this.deliveryCounts.listTold(downtime.id)).length > 0;
    const { isTellingStart, isTellingEnd } = downtime.steps.telling;
    return {
      offer,
      ...{ isStartTold: isOn && isTellingStart, isFinishTold: isOn && isTellingEnd },
      ...{ isExtendTold: isKnown, isCancelTold: isKnown },
    };
  }
}

import type { IComponentSignal } from '@stainlex/status';

import type { ITimePartParts } from '../interfaces/i-time-part-parts.js';
import { tellNotice } from './tell-notice.function.js';

/**
 * Tells the team of drafts that wait or were withdrawn, of what was published or resolved by itself, and of incidents whose
 * checks pass again (F50, design part 2 §6.5 and §6.6).
 *
 * @remarks
 * The message names the checks, which readers never see, and leads to the screen of the draft. That screen only shows it:
 * publishing takes the button, because mail scanners open links.
 */
export class DraftAlertService {
  /** @param parts - finds what there is to tell, tells it, and remembers it. */
  constructor(
    private readonly parts: Pick<ITimePartParts, 'alerts' | 'adminUrl' | 'clockServices'>,
  ) {}

  /**
   * Tells the team what it does not know yet.
   *
   * @param pageId - the page.
   * @param signals - what the checks say this minute.
   */
  async tellTeam(pageId: string, signals: readonly IComponentSignal[]): Promise<void> {
    const { draftNotices } = this.parts.clockServices;
    for (const notice of await draftNotices.listNotices(pageId, signals)) {
      await tellNotice(notice, this.parts);
    }
  }
}

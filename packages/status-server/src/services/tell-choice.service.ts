import { type IIncident, type IStatusReader, NoticeAudienceService } from '@stainlex/status';

import { tellWords } from '../browser/tell-words.js';
import type { IAudienceGroup, ITellAudience } from '../interfaces/i-tell-audience.js';
import type { ITellOffer } from '../interfaces/i-tell-offer.js';
import type { SendSwitchService } from './send-switch.service.js';

/** How many ways of choosing components a form carries at most. */
const groupsInForm = 500;

/** People who chose the same, with the ids of the components in one text. */
interface IGroupRow {
  componentIds: string;
  count: number;
}

/** The components of a notice. */
interface IToldComponentsRow {
  componentIdsJson: string;
}

/** The one row that counts people. */
interface IPeopleRow {
  count: number;
}

/**
 * Says who will be told, and decides whether they are (F50, design part 2 §7; SP-38): the words under a button and what is written
 * come from here.
 *
 * @remarks
 * The count uses the conditions by which the messages are made. While no status update can go out by email, the screens
 * say nothing about telling people, or that nobody is told.
 */
export class TellChoiceService {
  private readonly audiences = new NoticeAudienceService();

  /**
   * @param reader - reads the database.
   * @param sendSwitch - knows whether a test email has passed; `null` while `status.yml` lets nobody sign up for emails.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly sendSwitch: Pick<SendSwitchService, 'isOn'> | null,
  ) {}

  /**
   * Finds how many people would be told now.
   *
   * @param pageId - the page.
   * @param componentIds - the components it is about. Whoever has the whole page is always told.
   * @returns how it stands; `null` when nobody can sign up, so that no screen speaks of it.
   */
  async findOffer(pageId: string, componentIds: readonly string[]): Promise<ITellOffer | null> {
    if (this.sendSwitch === null) return null;
    if (!(await this.sendSwitch.isOn())) return { count: null };
    const [row] = await this.reader.readAll<IPeopleRow>(
      this.audiences.toCount(pageId, componentIds),
    );
    return { count: row?.count ?? 0 };
  }

  /**
   * Finds how many people would be told of what an incident or a downtime says now.
   *
   * @param pageId - the page.
   * @param event - it.
   * @returns as {@link findOffer}.
   */
  findOfferFor(
    pageId: string,
    { components }: Pick<IIncident, 'components'>,
  ): Promise<ITellOffer | null> {
    return this.findOffer(
      pageId,
      components.map(({ id }) => id),
    );
  }

  /**
   * Finds how many people follow what, for the script of a form in which components can be chosen.
   *
   * @param pageId - the page.
   * @returns the counts; `null` while no status update goes out.
   */
  async findAudience(pageId: string): Promise<ITellAudience | null> {
    const offer = await this.findOffer(pageId, []);
    if (typeof offer?.count !== 'number') return null;
    const rows = await this.reader.readAll<IGroupRow>(
      this.audiences.toGroups(pageId, groupsInForm + 1),
    );
    const groups = rows.map(({ componentIds, count }): IAudienceGroup => ({
      componentIds: componentIds.split(' '),
      count,
    }));
    return { wholePageCount: offer.count, groups: groups.length > groupsInForm ? null : groups };
  }

  /**
   * Counts who is told of one change of an incident or a downtime.
   *
   * @param pageId - the page.
   * @param eventId - the incident or the downtime.
   * @param atMs - the time of the change, which its notice has too.
   * @returns how many people; `null` while no status update goes out by email.
   */
  async countTold(pageId: string, eventId: string, atMs: number): Promise<number | null> {
    const [notice] = await this.reader.readAll<IToldComponentsRow>({
      sql: `SELECT json_extract(detailJson, '$.componentIds') AS componentIdsJson FROM notice
  WHERE subjectKind = 'incident' AND subjectId = ?1 AND createdAt = ?2 AND kind = 'update' LIMIT 1`,
      values: [eventId, atMs],
    });
    const componentIds = JSON.parse(notice?.componentIdsJson ?? '[]') as string[];
    const offer = await this.findOffer(pageId, componentIds);
    if (typeof offer?.count !== 'number') return null;
    return notice === undefined ? 0 : offer.count;
  }

  /**
   * Decides whether an update is to be told, by what its maker chose and what its screen has said.
   *
   * @param isChosen - what the form says; `undefined` when it did not ask.
   * @returns the choice for the update; `undefined` when nobody can sign up, which leaves it as usual.
   */
  async resolveWanted(isChosen: boolean | undefined): Promise<boolean | undefined> {
    if (this.sendSwitch === null) return undefined;
    return (await this.sendSwitch.isOn()) && isChosen !== false;
  }

  /**
   * Says what became of the choice, after the press.
   *
   * @param pageId - the page.
   * @param event - the incident or the downtime as it is now.
   * @returns the sentence; empty when nobody can sign up, and when its last change said nothing to readers.
   */
  async describeTold(
    pageId: string,
    event: Pick<IIncident, 'components' | 'updates' | 'updatedAt'>,
  ): Promise<string> {
    const said = event.updates.find(
      ({ createdAt, isPublic }) => isPublic && createdAt === event.updatedAt,
    );
    const offer = said === undefined ? null : await this.findOfferFor(pageId, event);
    if (said === undefined || offer === null) return '';
    if (offer.count === null) return tellWords.off;
    return said.isTellingWanted ? tellWords.beingTold(offer.count) : tellWords.nobodyIs;
  }
}

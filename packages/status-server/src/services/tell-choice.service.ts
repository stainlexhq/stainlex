import {
  type IIncident,
  type IStatusReader,
  type IStatusStatement,
  NoticeAudienceService,
} from '@stainlex/status';

import { tellWords } from '../browser/tell-words.js';
import type { IDowntimeSpread } from '../interfaces/i-downtime-telling.js';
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

/** A notice. */
interface INoticeRow {
  id: string;
}

/** The page's revision that a change made. */
interface IRevisionRow {
  revision: number | null;
}

/** What `NoticeAudienceService.toSpread` finds. */
interface ISpreadRow {
  isWaiting: 0 | 1;
  componentIdsJson: string;
  toldComponentIdsJson: string | null;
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
   * @param toldComponentIds - of which people were told already, and are not told again; `null` leaves nobody out.
   * @returns how it stands; `null` when nobody can sign up, so that no screen speaks of it.
   */
  async findOffer(
    pageId: string,
    componentIds: readonly string[],
    toldComponentIds: readonly string[] | null = null,
  ): Promise<ITellOffer | null> {
    if (this.sendSwitch === null) return null;
    if (!(await this.sendSwitch.isOn())) return { count: null };
    return {
      count: await this.count(this.audiences.toCount(pageId, componentIds, toldComponentIds)),
    };
  }

  /**
   * Finds what a component that joins a downtime does when there is no new message.
   *
   * @param downtimeId - the downtime.
   * @returns it; `null` when nobody was to hear of the downtime so far, so that nobody hears of the component, and when nobody
   *   can sign up.
   */
  async findSpread(downtimeId: string): Promise<IDowntimeSpread | null> {
    if (this.sendSwitch === null) return null;
    const [row] = await this.reader.readAll<ISpreadRow>(this.audiences.toSpread(downtimeId));
    if (row === undefined) return null;
    const { componentIdsJson, isWaiting, toldComponentIdsJson } = row;
    return {
      isWaiting: isWaiting === 1,
      componentIds: JSON.parse(componentIdsJson) as string[],
      toldComponentIds:
        toldComponentIdsJson === null ? null : (JSON.parse(toldComponentIdsJson) as string[]),
    };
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
   * @param eventId - the incident or the downtime.
   * @param revision - the page's revision that the change made.
   * @returns how many people; `null` while no status update goes out by email.
   */
  async countTold(eventId: string, revision: number | null): Promise<number | null> {
    if (this.sendSwitch === null || !(await this.sendSwitch.isOn())) return null;
    return (await this.countNotice(eventId, revision)) ?? 0;
  }

  /**
   * Decides whether an update is to be told, by what its maker chose and what its screen has said.
   *
   * @param isChosen - what the form says; `undefined` when it did not ask. Then it said that nobody is told, so nobody is.
   * @returns the choice for the update; `undefined` when nobody can sign up, which leaves it as usual.
   */
  async resolveWanted(isChosen: boolean | undefined): Promise<boolean | undefined> {
    if (this.sendSwitch === null) return undefined;
    return (await this.sendSwitch.isOn()) && isChosen === true;
  }

  /**
   * Says what became of the choice, after the press.
   *
   * @param pageId - the page.
   * @param event - the incident or the downtime as it is now.
   * @returns the sentence; empty when nobody can sign up, and when its last change had nothing to tell.
   */
  async describeTold(
    pageId: string,
    { id, updatedAt, updates }: Pick<IIncident, 'id' | 'updates' | 'updatedAt'>,
  ): Promise<string> {
    if (this.sendSwitch === null) return '';
    const isSaid = updates.some(({ createdAt, isPublic }) => isPublic && createdAt === updatedAt);
    const [change] = await this.reader.readAll<IRevisionRow>({
      sql: `SELECT json_extract(detailJson, '$.revision') AS revision FROM change
  WHERE pageId = ?1 AND at = ?2 AND targetId = ?3 ORDER BY rowid DESC LIMIT 1`,
      values: [pageId, updatedAt, id],
    });
    const count = await this.countNotice(id, change?.revision ?? null);
    // A component that joins has people told, though the change says nothing itself.
    if (!isSaid && count === null) return '';
    if (!(await this.sendSwitch.isOn())) return tellWords.off;
    return count === null ? tellWords.nobodyIs : tellWords.beingTold(count);
  }

  /**
   * Counts whom the notice of a change goes to. It is known by the revision, since one that waits still keeps its time when a
   * later change makes it be for more people.
   *
   * @returns how many people; `null` when the change has people told of nothing.
   */
  private async countNotice(eventId: string, revision: number | null): Promise<number | null> {
    const [notice] = await this.reader.readAll<INoticeRow>({
      sql: `SELECT id FROM notice WHERE subjectKind = 'incident' AND subjectId = ?1 AND kind = 'update'
    AND json_extract(detailJson, '$.revision') = ?2 ORDER BY createdAt DESC LIMIT 1`,
      values: [eventId, revision],
    });
    return notice === undefined ? null : this.count(this.audiences.toNoticeCount(notice.id));
  }

  private async count(statement: IStatusStatement): Promise<number> {
    const [row] = await this.reader.readAll<IPeopleRow>(statement);
    return row?.count ?? 0;
  }
}

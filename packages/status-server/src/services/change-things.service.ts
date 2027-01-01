import {
  ChangeTargetKind,
  type IChangeRecord,
  type IStatusContentServices,
  type IStatusReader,
} from '@stainlex/status';

import { changeLogWords } from '../constants/change-log-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IChangedThing } from '../interfaces/i-changed-thing.js';
import type { IChangedThingRow } from '../interfaces/i-changed-thing-row.js';
import type { IDeletionRow } from '../interfaces/i-deletion-row.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { toComponentPath } from './component-facts.function.js';
import { toDowntimePath } from './downtime-facts.function.js';
import { toIncidentPath } from './incident-facts.function.js';
import { toPersonPath } from './person-path.function.js';

/** What everything has that is no incident. */
const noIncident = { isDowntime: false, draftPublishedAt: null };

/** The screen of each kind of row; a key has none of its own. */
const paths: Record<IChangedThingRow['kind'], (thing: IChangedThingRow) => string | null> = {
  incident: toIncidentPath,
  maintenance: toDowntimePath,
  componentGroup: ({ id }) => `/components/groups/${id}`,
  apiToken: () => null,
  emergencyFile: () => null,
  template: ({ id }) => `/templates?edit=${id}`,
};

/** Finds what the ids in the change log are called (F50, design appendix §D, screen 9), also of what is deleted by now. */
export class ChangeThingsService {
  private readonly reader: IStatusReader;

  private readonly content: Pick<IStatusContentServices, 'components'>;

  /** @param parts - what the change log is built from. */
  constructor(private readonly parts: Pick<IHomeScreenParts, 'reader' | 'content' | 'members'>) {
    this.reader = parts.reader;
    this.content = parts.content;
  }

  /**
   * Finds everything some changes name: who made them, what they were about, and the components in their old values.
   *
   * @param pageId - the page.
   * @param changes - the changes.
   * @param member - who looks. Only an owner has a way to the screen of a person.
   * @returns the things by their ids. Ids are random, so no two kinds share one.
   */
  async readThings(
    pageId: string,
    changes: readonly IChangeRecord[],
    { role }: ISignedInMember,
  ): Promise<ReadonlyMap<string, IChangedThing>> {
    const ids = [...new Set(changes.flatMap(({ actor, target }) => [actor.id ?? '', target.id]))];
    const [people, components, rows] = await Promise.all([
      this.parts.members.readNames(ids),
      this.content.components.listWithArchived(pageId),
      this.readRows(pageId, ids),
    ]);
    const things = new Map<string, IChangedThing>(listSubscribers(changes));
    for (const [id, name] of people) {
      things.set(id, {
        ...noIncident,
        name,
        path: role === MemberRole.owner ? toPersonPath(id) : null,
      });
    }
    for (const component of components) {
      const path = component.archivedAt === null ? toComponentPath(component) : null;
      things.set(component.id, { ...noIncident, name: component.name, path });
    }
    for (const row of rows) {
      const { id, name, kind, draftPublishedAt } = row;
      const isDowntime = kind === 'maintenance';
      const shownName = name === '' ? changeLogWords.thePage : name;
      things.set(id, { name: shownName, path: paths[kind](row), isDowntime, draftPublishedAt });
    }
    const deletedThings = await this.readDeleted(pageId, changes, things);
    return new Map([...deletedThings, ...things]);
  }

  /** @returns the incidents, the downtime, the templates and the keys with these ids, and every group: an old order can name any. */
  private readRows(pageId: string, ids: readonly string[]): Promise<IChangedThingRow[]> {
    return this.reader.readAll<IChangedThingRow>({
      sql: `SELECT id, name, kind, CASE WHEN publishedAt > createdAt THEN publishedAt END AS draftPublishedAt
    FROM incident WHERE id IN (SELECT value FROM json_each(?2))
  UNION ALL SELECT id, name, 'apiToken', NULL FROM apiToken WHERE id IN (SELECT value FROM json_each(?2))
  UNION ALL SELECT id, name, 'componentGroup', NULL FROM componentGroup WHERE pageId = ?1
  UNION ALL SELECT id, name, 'template', NULL FROM template WHERE id IN (SELECT value FROM json_each(?2))
  UNION ALL SELECT entry.id, COALESCE(json_extract(documentJson, '$.fields.name'), incident.name, component.name, ''),
    'emergencyFile', NULL FROM emergencyEntry AS entry
    LEFT JOIN incident ON incident.id = json_extract(documentJson, '$.incidentId')
    LEFT JOIN component ON component.id = json_extract(documentJson, '$.fields.componentId')
    WHERE entry.id IN (SELECT value FROM json_each(?2)) AND entry.state = 'decided'`,
      values: [pageId, JSON.stringify(ids)],
    });
  }

  /** @returns what is not there any more, as the change that deleted it kept it; mostly there is none, and nothing to read. */
  private async readDeleted(
    pageId: string,
    changes: readonly IChangeRecord[],
    present: ReadonlyMap<string, IChangedThing>,
  ): Promise<Map<string, IChangedThing>> {
    const goneIds = changes.flatMap(({ target, replacedTexts }) => [
      ...(isDeletable(target.kind) ? [target.id] : []),
      ...replacedTexts
        .filter(({ name }) => name === 'order' || name === 'groupId')
        .flatMap(({ text }) => text.split(' ')),
    ]);
    const missingIds = goneIds.filter((id) => id !== '' && !present.has(id));
    if (missingIds.length === 0) {
      return new Map();
    }
    const rows = await this.reader.readAll<IDeletionRow>({
      sql: `SELECT targetId, detailJson FROM change
  WHERE pageId = ?1 AND action = 'delete' AND targetId IN (SELECT value FROM json_each(?2))`,
      values: [pageId, JSON.stringify(missingIds)],
    });
    return new Map(rows.map(({ targetId, detailJson }) => [targetId, toDeletedThing(detailJson)]));
  }
}

/** @returns the subscribers, by their ids alone: the log has no address, also not of somebody who is still there. */
function listSubscribers(changes: readonly IChangeRecord[]): Array<[string, IChangedThing]> {
  return changes
    .filter(({ target }) => target.kind === ChangeTargetKind.subscriber)
    .map(({ target: { id } }) => [id, { ...noIncident, name: id, path: null }]);
}

/** @returns whether a thing of this kind can be deleted; people, keys and components only end. */
function isDeletable(kind: ChangeTargetKind): boolean {
  return (
    kind === ChangeTargetKind.incident ||
    kind === ChangeTargetKind.componentGroup ||
    kind === ChangeTargetKind.template
  );
}

/** @returns what the change that deleted a thing says of it. Only downtime has a planned start. */
function toDeletedThing(detailJson: string): IChangedThing {
  const { replacedTexts } = JSON.parse(detailJson) as Pick<IChangeRecord, 'replacedTexts'>;
  const texts = new Map(replacedTexts.map(({ name, text }) => [name, text]));
  const isDowntime = texts.has('scheduledFor');
  return { name: texts.get('name') ?? '', path: null, isDowntime, draftPublishedAt: null };
}

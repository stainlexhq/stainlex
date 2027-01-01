import type { IRandom } from '@stainlex/writer-kit';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IComponentGroup } from '../interfaces/i-component-group.js';
import type { IComponentGroupFields } from '../interfaces/i-component-group-fields.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import { readNextPosition } from './next-position.function.js';
import { readComponentGroups, readComponents } from './read-components.function.js';
import { createStatusId } from './status-id.function.js';

/** What a new group is unless its maker says otherwise. */
const newGroupFields: Omit<IComponentGroupFields, 'name'> = { description: null, componentIds: [] };

/**
 * Lists, makes, changes and deletes the groups of components (F50, SP-11, SP-12). There is one level, and a group may be
 * empty.
 */
export class ComponentGroupService {
  /**
   * @param store - reads and writes the page.
   * @param random - for the groups' ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly random: IRandom,
  ) {}

  /**
   * Lists the groups.
   *
   * @param pageId - the page.
   * @returns the groups in the page's order, empty ones included.
   */
  list(pageId: string): Promise<IComponentGroup[]> {
    return readComponentGroups(this.store.reader, pageId);
  }

  /**
   * Makes a group, last on the page.
   *
   * @param request - who asks.
   * @param fields - its name, and its description and components if it has any.
   * @returns the change as logged; its target is the new group.
   * @throws {ChangeRefusedException} when the name is empty.
   * @throws {TargetMissingException} when one of the components is not there.
   */
  create(
    request: IContentRequest,
    fields: Partial<IComponentGroupFields> & Pick<IComponentGroupFields, 'name'>,
  ): Promise<IChangeRecord> {
    const id = createStatusId(this.random);
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'create',
        target: { kind: ChangeTargetKind.componentGroup, id, isNew: true },
        writtenTexts: toChangeTexts(fields),
      },
      plan: async ({ reader, atMs }) => {
        const created = mergeFields({ ...newGroupFields, name: fields.name }, fields);
        assertNamed(created);
        const position = await readNextPosition(reader, pageId, null);
        return {
          statements: [
            {
              sql: `INSERT INTO componentGroup (id, pageId, name, description, position, createdAt, updatedAt)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
              values: [id, pageId, created.name, created.description, position, atMs],
            },
            ...(await planMembers(reader, pageId, id, created.componentIds)),
          ],
          replacedTexts: [],
        };
      },
    });
  }

  /**
   * Changes a group's texts or its components.
   *
   * @param request - who asks.
   * @param groupId - the group.
   * @param fields - what is to change; a field left out stays as it is.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the name is empty.
   * @throws {TargetMissingException} when the group or one of the components is not there.
   */
  change(
    request: IContentRequest,
    groupId: string,
    fields: Partial<IComponentGroupFields>,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.componentGroup, id: groupId },
        writtenTexts: toChangeTexts(fields),
      },
      plan: async ({ reader, atMs }) => {
        const present = await requireGroupFields(reader, pageId, groupId);
        const changed = mergeFields(present, fields);
        assertNamed(changed);
        // A new name moves nothing: an import would take new places for an order that somebody made here.
        const isRegrouped =
          JSON.stringify(changed.componentIds) !== JSON.stringify(present.componentIds);
        return {
          statements: [
            {
              sql: 'UPDATE componentGroup SET name = ?2, description = ?3, updatedAt = ?4 WHERE id = ?1',
              values: [groupId, changed.name, changed.description, atMs],
            },
            ...(isRegrouped
              ? await planMembers(reader, pageId, groupId, changed.componentIds)
              : []),
          ],
          replacedTexts: toChangeTexts(present, fields),
        };
      },
    });
  }

  /**
   * Deletes a group. Its components stay on the page, last and in their order; Statuspage too leaves them without a group.
   *
   * @param request - who asks.
   * @param groupId - the group.
   * @returns the change as logged, with the group's texts and components.
   * @throws {TargetMissingException} when the group is not there.
   */
  delete(request: IContentRequest, groupId: string): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'delete',
        target: { kind: ChangeTargetKind.componentGroup, id: groupId },
        writtenTexts: [],
      },
      plan: async ({ reader }) => {
        const present = await requireGroupFields(reader, pageId, groupId);
        return {
          statements: [
            ...(await planMembers(reader, pageId, groupId, [])),
            // An archived component keeps its group until the group goes.
            { sql: 'UPDATE component SET groupId = NULL WHERE groupId = ?1', values: [groupId] },
            { sql: 'DELETE FROM componentGroup WHERE id = ?1', values: [groupId] },
          ],
          replacedTexts: toChangeTexts(present),
        };
      },
    });
  }
}

/** Refuses a group without a name. */
function assertNamed({ name }: IComponentGroupFields): void {
  if (name.trim() === '') throw new ChangeRefusedException(ChangeRefusal.nameMissing);
}

/** @returns what a person can set on the group, as it is; throws when the group is not there. */
async function requireGroupFields(
  reader: IStatusReader,
  pageId: string,
  groupId: string,
): Promise<IComponentGroupFields> {
  const groups = await readComponentGroups(reader, pageId);
  const group = groups.find(({ id }) => id === groupId);
  if (group === undefined) throw new TargetMissingException(ChangeTargetKind.componentGroup);
  const components = await readComponents(reader, pageId);
  const componentIds = components
    .filter((component) => component.groupId === groupId && component.archivedAt === null)
    .map(({ id }) => id);
  return { name: group.name, description: group.description, componentIds };
}

/**
 * Makes the statements that give a group exactly these components, in this order.
 *
 * @param reader - the content write's reader.
 * @param pageId - the page.
 * @param groupId - the group.
 * @param componentIds - the components.
 * @returns the statements; those that leave the group come last on the page, in their order.
 * @throws {TargetMissingException} when one of the components is not on the page.
 */
async function planMembers(
  reader: IStatusReader,
  pageId: string,
  groupId: string,
  componentIds: readonly string[],
): Promise<IStatusStatement[]> {
  const components = await readComponents(reader, pageId);
  const currentIds = new Set(
    components.filter(({ archivedAt }) => archivedAt === null).map(({ id }) => id),
  );
  if (componentIds.some((id) => !currentIds.has(id))) {
    throw new TargetMissingException(ChangeTargetKind.component);
  }
  const membersJson = JSON.stringify([...new Set(componentIds)]);
  return [
    {
      sql: `UPDATE component SET groupId = NULL, position = position + ?3
  WHERE groupId = ?1 AND archivedAt IS NULL AND id NOT IN (SELECT value FROM json_each(?2))`,
      values: [groupId, membersJson, await readNextPosition(reader, pageId, null)],
    },
    {
      sql: `UPDATE component SET groupId = ?1, position = place.key FROM json_each(?2) AS place
  WHERE component.id = place.value`,
      values: [groupId, membersJson],
    },
  ];
}

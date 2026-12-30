import type { IRandom } from '@stainlex/writer-kit';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IComponent } from '../interfaces/i-component.js';
import type { IComponentFields } from '../interfaces/i-component-fields.js';
import type { IIncidentClaim } from '../interfaces/i-incident-claim.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import type { ComponentStartDateService } from './component-start-date.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import { readNextPosition } from './next-position.function.js';
import { readComponentGroups, readComponents } from './read-components.function.js';
import { readIncidentClaims } from './read-incident-claims.function.js';
import { createStatusId } from './status-id.function.js';

/** What a new component is unless its maker says otherwise. */
const newComponentFields: Omit<IComponentFields, 'name'> = {
  description: null,
  groupId: null,
  ownStatus: ComponentStatus.operational,
  startDate: null,
  isUptimeShown: true,
  isShownOnlyWhenDegraded: false,
  isAutomatic: false,
  isAutomaticTold: false,
};

/**
 * Lists, makes, changes and archives the components of a page (F50, SP-8, SP-9, SP-14, SP-24).
 *
 * @remarks
 * A component is never deleted, because incidents, uptime and old pages name it. Archiving takes it off the page and keeps
 * its record.
 */
export class ComponentService {
  /**
   * @param store - reads and writes the page.
   * @param statuses - keeps the record of what each component shows.
   * @param startDates - lets a component count from an earlier day.
   * @param random - for the components' ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly statuses: ComponentStatusService,
    private readonly startDates: ComponentStartDateService,
    private readonly random: IRandom,
  ) {}

  /**
   * Lists the components on the page.
   *
   * @param pageId - the page.
   * @returns the components in the page's order, those of one group together.
   */
  async list(pageId: string): Promise<IComponent[]> {
    const components = await this.listWithArchived(pageId);
    return components.filter(({ archivedAt }) => archivedAt === null);
  }

  /**
   * Lists every component the page ever had, for what tells of the past: old incidents and uptime.
   *
   * @param pageId - the page.
   * @returns the components; `archivedAt` says which have left the page.
   */
  listWithArchived(pageId: string): Promise<IComponent[]> {
    return readComponents(this.store.reader, pageId);
  }

  /**
   * Lists what open incidents and running downtime say about the components, which is why a component can show another
   * status than its own.
   *
   * @param pageId - the page.
   * @returns the claims, those of the latest incident first.
   */
  listIncidentClaims(pageId: string): Promise<IIncidentClaim[]> {
    return readIncidentClaims(this.store.reader, pageId);
  }

  /**
   * Puts a component on the page, last in its group or, without one, last of all.
   *
   * @param request - who asks.
   * @param fields - its name, and whatever is not as usual.
   * @returns the change as logged; its target is the new component.
   * @throws {ChangeRefusedException} when the name is empty or the start date is not a day.
   * @throws {TargetMissingException} when the group is not there.
   */
  create(
    request: IContentRequest,
    fields: Partial<IComponentFields> & Pick<IComponentFields, 'name'>,
  ): Promise<IChangeRecord> {
    const id = createStatusId(this.random);
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'create',
        target: { kind: ChangeTargetKind.component, id, isNew: true },
        writtenTexts: toChangeTexts(fields),
      },
      plan: async (context) => {
        const created = mergeFields({ ...newComponentFields, name: fields.name }, fields);
        await assertFits(context.reader, pageId, created);
        const position = await readNextPosition(context.reader, pageId, created.groupId);
        const { startDate } = created;
        return {
          statements: [
            {
              sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt)
  VALUES (?1, ?2, ?3, ?4, ?5, ?5)`,
              values: [id, pageId, created.name, position, context.atMs],
            },
            toFieldsUpdate(id, created, context.atMs),
            ...(await this.startDates.planStartDate(context, {
              pageId,
              componentId: id,
              startDate,
            })),
            ...this.statuses.toSpanStatements(pageId, context.atMs),
          ],
          replacedTexts: [],
        };
      },
    });
  }

  /**
   * Changes a component: its texts, its group, its start date, its switches, or its status by hand. In another group it
   * comes last.
   *
   * @remarks
   * A status set by hand is only one of the claims: while an open incident claims a worse one, the page shows that.
   *
   * @param request - who asks.
   * @param componentId - the component.
   * @param fields - what is to change; a field left out stays as it is.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the name is empty, or the start date is not a day or would hide downtime.
   * @throws {TargetMissingException} when the component or its new group is not there, or the component is archived.
   */
  change(
    request: IContentRequest,
    componentId: string,
    fields: Partial<IComponentFields>,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.component, id: componentId },
        writtenTexts: toChangeTexts(fields),
      },
      plan: async (context) => {
        const present = await requireComponent(context.reader, pageId, componentId);
        const changed = mergeFields<IComponentFields>(present, fields);
        await assertFits(context.reader, pageId, changed);
        const position =
          changed.groupId === present.groupId
            ? present.position
            : await readNextPosition(context.reader, pageId, changed.groupId);
        const startDate = changed.startDate === present.startDate ? null : changed.startDate;
        return {
          statements: [
            {
              sql: 'UPDATE component SET position = ?2 WHERE id = ?1',
              values: [componentId, position],
            },
            toFieldsUpdate(componentId, changed, context.atMs),
            ...(await this.startDates.planStartDate(context, { pageId, componentId, startDate })),
            ...this.statuses.toSpanStatements(pageId, context.atMs),
          ],
          replacedTexts: toChangeTexts<IComponentFields>(present, fields),
        };
      },
    });
  }

  /**
   * Takes a component off the page for good. Its record stays, and so does what open incidents say about it.
   *
   * @param request - who asks.
   * @param componentId - the component.
   * @returns the change as logged.
   * @throws {TargetMissingException} when the component is not there or is archived already.
   */
  archive(request: IContentRequest, componentId: string): Promise<IChangeRecord> {
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'archive',
        target: { kind: ChangeTargetKind.component, id: componentId },
        writtenTexts: [],
      },
      plan: async ({ reader, atMs }) => {
        const { name } = await requireComponent(reader, request.change.pageId, componentId);
        return {
          statements: [
            {
              sql: 'UPDATE component SET archivedAt = ?2, updatedAt = ?2 WHERE id = ?1',
              values: [componentId, atMs],
            },
          ],
          replacedTexts: toChangeTexts({ name }),
        };
      },
    });
  }
}

/** Refuses a component without a name, or in a group that is not there. */
async function assertFits(
  reader: IStatusReader,
  pageId: string,
  { name, groupId }: IComponentFields,
): Promise<void> {
  if (name.trim() === '') throw new ChangeRefusedException(ChangeRefusal.nameMissing);
  if (groupId === null) return;
  const groups = await readComponentGroups(reader, pageId);
  if (!groups.some(({ id }) => id === groupId)) {
    throw new TargetMissingException(ChangeTargetKind.componentGroup);
  }
}

/** @returns the component; throws when it is not on the page. */
async function requireComponent(
  reader: IStatusReader,
  pageId: string,
  componentId: string,
): Promise<IComponent> {
  const components = await readComponents(reader, pageId);
  const component = components.find(({ id }) => id === componentId);
  if (component?.archivedAt !== null) {
    throw new TargetMissingException(ChangeTargetKind.component);
  }
  return component;
}

/** @returns the update that writes every field a person can set. */
function toFieldsUpdate(
  componentId: string,
  fields: IComponentFields,
  atMs: number,
): IStatusStatement {
  return {
    sql: `UPDATE component SET name = ?2, description = ?3, groupId = ?4, ownStatus = ?5, startDate = ?6,
  isUptimeShown = ?7, isShownOnlyWhenDegraded = ?8, isAutomatic = ?9, isAutomaticTold = ?10, updatedAt = ?11 WHERE id = ?1`,
    values: [
      ...[componentId, fields.name, fields.description, fields.groupId, fields.ownStatus],
      ...[fields.startDate, Number(fields.isUptimeShown), Number(fields.isShownOnlyWhenDegraded)],
      ...[Number(fields.isAutomatic), Number(fields.isAutomaticTold), atMs],
    ],
  };
}

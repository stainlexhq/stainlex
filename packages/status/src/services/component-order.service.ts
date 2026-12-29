import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { toChangeTexts } from './change-texts.function.js';
import { readComponentGroups, readComponents } from './read-components.function.js';

/**
 * Puts the components and the groups of a page in order (F50, SP-13).
 *
 * @remarks
 * There is one list for each group, and one for the page, in which groups and components without a group stand together.
 * The order belongs to the page, so of two people who order at the same time the second is asked.
 */
export class ComponentOrderService {
  /** @param store - reads and writes the page. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Orders one list.
   *
   * @param request - who asks.
   * @param groupId - the group whose components are ordered; `null` for the page's own list.
   * @param orderedIds - the ids in their new order. Whatever the maker did not know of, such as a component somebody added
   *   in the meantime, comes after them.
   * @returns the change as logged, with the old order.
   * @throws {ChangeRefusedException} when an id is not in the list.
   */
  order(
    request: IContentRequest,
    groupId: string | null,
    orderedIds: readonly string[],
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'order',
        target: { kind: ChangeTargetKind.page, id: pageId },
        writtenTexts: toChangeTexts({ groupId, order: orderedIds }),
      },
      plan: async ({ reader }) => {
        const presentIds = await readOrder(reader, pageId, groupId);
        const listed = new Set(presentIds);
        if (orderedIds.some((id) => !listed.has(id))) {
          throw new ChangeRefusedException(ChangeRefusal.orderOutdated);
        }
        const orderJson = JSON.stringify([...new Set([...orderedIds, ...presentIds])]);
        return {
          statements: [
            toPlacesUpdate('component', orderJson),
            toPlacesUpdate('componentGroup', orderJson),
          ],
          replacedTexts: toChangeTexts({ order: presentIds }),
        };
      },
    });
  }
}

/** @returns the ids of one list in their present order. */
async function readOrder(
  reader: IStatusReader,
  pageId: string,
  groupId: string | null,
): Promise<string[]> {
  const components = await readComponents(reader, pageId);
  const members = components.filter(
    (component) => component.archivedAt === null && component.groupId === groupId,
  );
  const groups = groupId === null ? await readComponentGroups(reader, pageId) : [];
  return [...members, ...groups].sort((a, b) => a.position - b.position).map(({ id }) => id);
}

/** @returns the update that gives each row of a table its place in a JSON list of ids. */
function toPlacesUpdate(
  table: 'component' | 'componentGroup',
  orderJson: string,
): IStatusStatement {
  return {
    sql: `UPDATE ${table} SET position = place.key FROM json_each(?1) AS place WHERE ${table}.id = place.value`,
    values: [orderJson],
  };
}

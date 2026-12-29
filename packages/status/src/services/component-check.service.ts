import { troubleStatuses } from '../constants/page-states.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IComponentCheck } from '../interfaces/i-component-check.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IWatchingCheck } from '../interfaces/i-watching-check.js';
import { readComponentChecks } from './read-component-checks.function.js';
import { readComponents } from './read-components.function.js';

/** @returns the checks as the one text the change log keeps: each name, with its status where that is fixed. */
function toCheckTexts(checks: readonly IWatchingCheck[]): IChangeText[] {
  const names = checks.map(({ checkName, fixedStatus }) =>
    fixedStatus === null ? checkName : `${checkName}=${fixedStatus}`,
  );
  return [{ name: 'checks', text: names.sort().join(' ') }];
}

/** Lists and sets which checks of the monitor watch a component (F50, design part 2 §6.3). */
export class ComponentCheckService {
  /** @param store - reads and writes the page. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Lists the checks of all components on the page.
   *
   * @param pageId - the page.
   * @returns the checks by name. One check may watch several components.
   */
  list(pageId: string): Promise<IComponentCheck[]> {
    return readComponentChecks(this.store.reader, pageId);
  }

  /**
   * Makes these checks the ones that watch a component, and no others.
   *
   * @param request - who asks.
   * @param componentId - the component.
   * @param checks - the checks, each once.
   * @returns the change as logged, with the checks as they were.
   * @throws {ChangeRefusedException} when a fixed status is not one of trouble.
   * @throws {TargetMissingException} when the component is not there or is archived.
   */
  setChecks(
    request: IContentRequest,
    componentId: string,
    checks: readonly IWatchingCheck[],
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.component, id: componentId },
        writtenTexts: toCheckTexts(checks),
      },
      plan: async ({ reader }) => {
        const components = await readComponents(reader, pageId);
        const component = components.find(({ id }) => id === componentId);
        if (component?.archivedAt !== null) {
          throw new TargetMissingException(ChangeTargetKind.component);
        }
        const isWellMeant = checks.every(
          ({ fixedStatus }) => fixedStatus === null || troubleStatuses.includes(fixedStatus),
        );
        if (!isWellMeant) throw new ChangeRefusedException(ChangeRefusal.checkStatusInvalid);
        const present = await readComponentChecks(reader, pageId);
        return {
          statements: [
            { sql: 'DELETE FROM componentCheck WHERE componentId = ?1', values: [componentId] },
            {
              sql: `INSERT INTO componentCheck (componentId, checkName, fixedStatus)
  SELECT ?1, value ->> 'checkName', value ->> 'fixedStatus' FROM json_each(?2)`,
              values: [componentId, JSON.stringify(checks)],
            },
          ],
          replacedTexts: toCheckTexts(present.filter((check) => check.componentId === componentId)),
        };
      },
    });
  }
}

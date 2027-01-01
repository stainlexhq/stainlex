import {
  type ISubscriberChoice,
  type IStatusReader,
  labelComponents,
  signUpFormParts,
} from '@stainlex/status';

import type { IScopeChoice } from '../interfaces/i-scope-choice.js';

/** A group of components. */
interface IGroupRow {
  id: string;
  name: string;
}

/** A component, and whether the person chose it. */
interface IChosenComponentRow extends IGroupRow {
  groupId: string | null;
  isChosen: 0 | 1;
}

/** Knows which components a person can choose, and which they did (F50, design part 2 §10.1). */
export class SubscriberChoiceService {
  /** @param reader - reads the page's components. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Reads the choice in a form. It looks at the page's components, and never at its subscribers.
   *
   * @param form - what was sent.
   * @returns the choice; `null` when it is neither the whole page nor any component on it.
   */
  async readChoice(form: FormData): Promise<IScopeChoice | null> {
    const { componentField, scopeField, someComponents, wholePage } = signUpFormParts;
    const scope = form.get(scopeField);
    if (scope === wholePage) return { isWholePage: true, componentIds: [] };
    if (scope !== someComponents) return null;
    const chosenIds = form.getAll(componentField).filter((id) => typeof id === 'string');
    const componentIds = await this.listOnPage(chosenIds);
    return componentIds.length === 0 ? null : { isWholePage: false, componentIds };
  }

  /**
   * Lists the components that are on the page now, in its order.
   *
   * @param subscriberId - the person.
   * @returns each with its name, and whether the person chose it.
   */
  listChoices(subscriberId: string): Promise<ISubscriberChoice[]> {
    return this.readComponents(subscriberId, 'archivedAt IS NULL');
  }

  /**
   * Lists everything a person chose, also what has left the page since: we still keep it.
   *
   * @param subscriberId - the person.
   * @returns the names, in the order of the page.
   */
  async listChosenNames(subscriberId: string): Promise<string[]> {
    const chosen = await this.readComponents(subscriberId, 'isChosen = 1');
    return chosen.map(({ label }) => label);
  }

  /** @returns the components of a condition, each with its name and whether the person chose it. */
  private async readComponents(
    subscriberId: string,
    condition: 'archivedAt IS NULL' | 'isChosen = 1',
  ): Promise<ISubscriberChoice[]> {
    const [components, groups] = await Promise.all([
      this.reader.readAll<IChosenComponentRow>({
        sql: `SELECT id, name, groupId, EXISTS (SELECT 1 FROM subscriberComponent
            WHERE subscriberId = ?1 AND componentId = component.id) AS isChosen
          FROM component WHERE ${condition} ORDER BY position, id`,
        values: [subscriberId],
      }),
      this.reader.readAll<IGroupRow>({ sql: 'SELECT id, name FROM componentGroup', values: [] }),
    ]);
    const labels = labelComponents(components, groups);
    return components.map(({ id, isChosen, name }) => ({
      id,
      label: labels.get(id) ?? name,
      isChosen: isChosen === 1,
    }));
  }

  /** @returns those of the ids that are components on the page now. */
  private async listOnPage(ids: readonly string[]): Promise<string[]> {
    const rows = await this.reader.readAll<Pick<IGroupRow, 'id'>>({
      sql: `SELECT id FROM component
        WHERE archivedAt IS NULL AND id IN (SELECT value FROM json_each(?1)) ORDER BY id`,
      values: [JSON.stringify(ids)],
    });
    return rows.map(({ id }) => id);
  }
}

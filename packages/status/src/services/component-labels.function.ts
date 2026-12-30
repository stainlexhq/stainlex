import { signUpWords } from '../constants/sign-up-words.constant.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';

/**
 * Names components where they stand in one list without their groups, as in the sign-up for emails.
 *
 * @param components - the components of the list.
 * @param groups - the groups of the page.
 * @returns the label of each, by its id: its name, and its group too where another one has the same name.
 */
export function labelComponents(
  components: ReadonlyArray<Pick<ISiteComponent, 'groupId' | 'id' | 'name'>>,
  groups: ReadonlyArray<Pick<ISiteGroup, 'id' | 'name'>>,
): ReadonlyMap<string, string> {
  const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
  const byName = Map.groupBy(components, ({ name }) => name);
  return new Map(
    components.map(({ groupId, id, name }) => {
      const group = groupNames.get(groupId ?? '');
      const isAmbiguous = (byName.get(name) ?? []).length > 1;
      return [
        id,
        isAmbiguous && group !== undefined ? signUpWords.componentOfGroup(name, group) : name,
      ];
    }),
  );
}

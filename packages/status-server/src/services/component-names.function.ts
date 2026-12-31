import type { IComponentNames } from '../interfaces/i-subscriber-list.js';

/** What stands between two names. */
const joint = '; ';

/** @returns a text with one space after each semicolon, and none at its ends, so that a cell somebody typed fits a name. */
function toNameKey(text: string): string {
  return text
    .split(';')
    .map((part) => part.trim())
    .join(joint);
}

/**
 * Reads the names of components as `status subscribers export` writes them, with `; ` between them. A name can have a semicolon
 * itself, so of several ways to read it the longest name counts.
 *
 * @param text - the cell.
 * @param names - the components of the page, as {@link indexComponentNames} gives them.
 * @returns the ids; `null` when a name is none of them.
 */
export function readComponentNames(
  text: string,
  { idsByName, longestName }: IComponentNames,
): string[] | null {
  const parts = toNameKey(text)
    .split(joint)
    .filter((part) => part !== '');
  const ids: string[] = [];
  for (let first = 0; first < parts.length;) {
    let count = Math.min(longestName, parts.length - first);
    let id = idsByName.get(parts.slice(first, first + count).join(joint));
    while (id === undefined && count > 1) {
      count -= 1;
      id = idsByName.get(parts.slice(first, first + count).join(joint));
    }
    if (id === undefined) return null;
    ids.push(id);
    first += count;
  }
  return ids;
}

/**
 * Sorts components by their names, for {@link readComponentNames}.
 *
 * @param labels - the name of each, by its id. Of two with one name the later one counts.
 * @returns the names.
 */
export function indexComponentNames(
  labels: ReadonlyArray<readonly [string, string]>,
): IComponentNames {
  const idsByName = new Map(labels.map(([id, name]) => [toNameKey(name), id]));
  const lengths = [...idsByName.keys()].map((name) => name.split(joint).length);
  return { idsByName, longestName: Math.max(1, ...lengths) };
}

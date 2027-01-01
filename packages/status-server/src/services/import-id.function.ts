import { statusIdPattern } from '@stainlex/status';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';

const usableId = new RegExp(`^${statusIdPattern}$`);

/** @returns whether something can keep its id here, where it becomes part of an address and the name of a file. */
export function isUsableId(id: string): boolean {
  return usableId.test(id);
}

/** The people who come over. The report names nobody. */
const peopleKinds: readonly ImportItemKind[] = [
  ImportItemKind.activeSubscriber,
  ImportItemKind.quarantinedSubscriber,
];

/**
 * What keeps its id here, where that becomes part of an address and the name of a file. Whoever has left is not among them: only a
 * hash of the address is kept of them, and somebody who said no stays out whatever their id is.
 */
const kindsWithIds: readonly ImportItemKind[] = [
  ...[ImportItemKind.component, ImportItemKind.componentGroup],
  ...[ImportItemKind.incident, ImportItemKind.template],
  ...peopleKinds,
];

/** The rows of one answer. */
interface ISplitItems {
  /** Those that can come over. */
  items: IImportItem[];
  /** What is noted of the others. */
  unusable: Array<IImportItem<ImportItemKind.unusableId>>;
}

/**
 * Parts what can come over from what cannot, because its id would be no address here (F50, task 1907).
 *
 * @param found - the rows of one answer.
 * @returns both.
 */
export function splitByIds(found: readonly IImportItem[]): ISplitItems {
  const isUsable = (item: IImportItem): boolean =>
    !kindsWithIds.includes(item.kind) || (isUsableId(item.externalId) && hasUsableUpdates(item));
  return {
    items: found.filter(isUsable),
    unusable: found
      .filter((item) => !isUsable(item) && !isListedGroup(item))
      .map(({ document, externalId, kind }) => ({
        kind: ImportItemKind.unusableId,
        externalId: `${kind}/${externalId}`,
        state: ImportItemState.read,
        document: { kind, name: peopleKinds.includes(kind) ? 'A subscriber' : readName(document) },
      })),
  };
}

/** @returns whether every update of an incident or a maintenance can keep its id; nothing else has any. */
function hasUsableUpdates({ document, kind }: IImportItem): boolean {
  if (kind !== ImportItemKind.incident) return true;
  return (document as IStatuspageIncident).incident_updates.every(({ id }) => isUsableId(id));
}

/** @returns whether a row is a group in the list of the components. It is in the list of the groups too, and is named there. */
function isListedGroup({ document, kind }: IImportItem): boolean {
  return (
    kind === ImportItemKind.component &&
    document !== null &&
    'group' in document &&
    document.group === true
  );
}

/** @returns what something is called there. */
function readName(document: IImportItem['document']): string {
  const name = document !== null && 'name' in document ? document.name : '';
  return typeof name === 'string' ? name : '';
}

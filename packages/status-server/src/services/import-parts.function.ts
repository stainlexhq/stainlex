import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import { ImportStep } from '../enums/import-step.enum.js';
import type { IImportPart, ImportPartState, IImportProgress } from '../interfaces/i-import-run.js';

const { reading, writing } = importScreenWords;

/** Which lists one part is made of. */
interface IReadPart {
  name: string;
  kinds: readonly ImportItemKind[];
  /** Those whose rows say something to a person: groups, for one, are among the components too. */
  countedKinds: readonly ImportItemKind[];
}

const { activeSubscriber, quarantinedSubscriber, subscriberCounts, unsubscribed } = ImportItemKind;

/** What is read of Statuspage, in its order; the uptime comes after all of it. */
const statuspageParts: readonly IReadPart[] = [
  { name: reading.parts.settings, kinds: [ImportItemKind.page], countedKinds: [] },
  {
    name: reading.parts.components,
    kinds: [ImportItemKind.component, ImportItemKind.componentGroup],
    countedKinds: [],
  },
  {
    name: reading.parts.incidents,
    kinds: [ImportItemKind.incident],
    countedKinds: [ImportItemKind.incident],
  },
  {
    name: reading.parts.templates,
    kinds: [ImportItemKind.template, ImportItemKind.metric],
    countedKinds: [],
  },
  {
    name: reading.parts.subscribers,
    kinds: [activeSubscriber, quarantinedSubscriber, unsubscribed, subscriberCounts],
    countedKinds: [activeSubscriber, quarantinedSubscriber],
  },
];

/** The same of Instatus, whose lists are others. */
const instatusParts: readonly IReadPart[] = [
  { name: reading.parts.settings, kinds: [ImportItemKind.page], countedKinds: [] },
  {
    name: reading.parts.components,
    kinds: [ImportItemKind.outage, ImportItemKind.component],
    countedKinds: [],
  },
  {
    name: reading.parts.incidents,
    kinds: [ImportItemKind.incident, ImportItemKind.maintenance],
    // Its maintenances are rows of that kind too.
    countedKinds: [ImportItemKind.incident],
  },
  {
    name: reading.parts.templates,
    kinds: [ImportItemKind.template, ImportItemKind.notice, ImportItemKind.metric],
    countedKinds: [],
  },
  // It is asked nothing more for this: the uptime is worked out from the outages.
  { name: reading.parts.uptime, kinds: [], countedKinds: [] },
  {
    name: reading.parts.subscribers,
    kinds: [activeSubscriber],
    countedKinds: [activeSubscriber],
  },
];

const partsBySource: Readonly<Record<ImportSource, readonly IReadPart[]>> = {
  [ImportSource.statuspage]: statuspageParts,
  [ImportSource.instatus]: instatusParts,
};

/** @returns the state of the part at a place, when the one at another place is under way. */
function toState(place: number, nowPlace: number): ImportPartState {
  if (place === nowPlace) return 'now';
  return place < nowPlace ? 'done' : 'later';
}

/** @returns the parts of the reading of a service, in their order, each with how far it is. */
export function listReadParts(
  { askedCount, lists, peopleGap, waitingCount }: IImportProgress,
  source: ImportSource,
): readonly IImportPart[] {
  // Of people who will not be read something else is said.
  const readParts = partsBySource[source].filter(
    ({ kinds }) => peopleGap === null || !kinds.includes(activeSubscriber),
  );
  const openPlace = readParts.findIndex(
    ({ kinds }) => !kinds.every((kind) => lists.get(kind)?.isRead === true),
  );
  const nowPlace = openPlace === -1 ? readParts.length : openPlace;
  const parts = readParts.map(({ countedKinds, name }, place) => {
    const count = countedKinds.reduce((sum, kind) => sum + (lists.get(kind)?.count ?? 0), 0);
    return {
      ...{ name, state: toState(place, nowPlace) },
      text: count === 0 ? '' : reading.counted(count),
    };
  });
  if (source === ImportSource.instatus) return parts;
  const state = toState(readParts.length, nowPlace);
  const text = state === 'now' ? reading.uptimeAsked(askedCount, waitingCount) : '';
  return [...parts, { name: reading.parts.uptime, state, text }];
}

/** @returns the steps of the writing; a step that was stopped is not under way. */
export function listWrittenParts(present: ImportStep, isStopped: boolean): readonly IImportPart[] {
  const steps = Object.values(ImportStep);
  const nowPlace = steps.indexOf(present);
  return steps.map((step, place) => {
    const state = toState(place, nowPlace);
    return {
      name: writing.steps[step],
      state: isStopped && state === 'now' ? 'later' : state,
      text: '',
    };
  });
}

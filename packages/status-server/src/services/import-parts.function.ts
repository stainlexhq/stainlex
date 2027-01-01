import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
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

/** What is read, in its order; the uptime comes after all of it. */
const readParts: readonly IReadPart[] = [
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

/** @returns the state of the part at a place, when the one at another place is under way. */
function toState(place: number, nowPlace: number): ImportPartState {
  if (place === nowPlace) return 'now';
  return place < nowPlace ? 'done' : 'later';
}

/** @returns the parts of the reading, in their order, each with how far it is. */
export function listReadParts({
  askedCount,
  lists,
  waitingCount,
}: IImportProgress): readonly IImportPart[] {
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

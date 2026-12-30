import { clockTimes } from '@stainlex/status/preview';

import { tellWords } from './tell-words.js';
import type { IDowntimeTellPlan, IDowntimeTold } from '../interfaces/i-downtime-telling.js';
import type { ITellAudience } from '../interfaces/i-tell-audience.js';
import type { ITellChoiceState, ITellOffer } from '../interfaces/i-tell-offer.js';

/**
 * The words about who will be told (F50, task 1796). The server draws them with every form, and the script keeps them right while
 * somebody chooses: both take them from here.
 */

const { downtime: words, nobodyWill, off } = tellWords;
const { missedAfterMs, noReminderAfterNewsMs, remindBeforeMs } = clockTimes;

/** What is said when nobody hears of anything. */
const nothingTold: Omit<IDowntimeTold, 'sentence'> = { now: '', before: '', start: '', end: '' };

/**
 * Writes the one sentence that says who will be told.
 *
 * @param offer - how it stands.
 * @param state - what the form says.
 * @returns the sentence, such as `1,204 people will be told.`
 */
export function describeWill(
  { count }: ITellOffer,
  { isOpenEnded = false }: Pick<ITellChoiceState, 'isOpenEnded'> = {},
): string {
  return count === null ? off : tellWords.willBeTold(count, isOpenEnded);
}

/**
 * Counts who would be told, as the server does it when the form is sent.
 *
 * @param audience - who follows what.
 * @param componentIds - the components it is about.
 * @returns how many people; `null` when they cannot be counted here.
 */
export function countPeople(
  { groups, wholePageCount }: ITellAudience,
  componentIds: readonly string[],
): number | null {
  if (componentIds.length === 0) return wholePageCount;
  return groups === null
    ? null
    : groups
        .filter((group) => group.componentIds.some((id) => componentIds.includes(id)))
        .reduce((sum, { count }) => sum + count, wholePageCount);
}

/** @returns whether a downtime that is saved now is still to be reminded of one hour before; as `DowntimeReminderService` does it. */
function describeReminder(plan: IDowntimeTellPlan): 'before' | 'now' | null {
  const { isNew, isTelling, nowMs, startMs, telling } = plan;
  if (!telling.isReminding) return null;
  if (startMs === null) return 'before';
  const isToldNow = isNew && isTelling;
  const dueMs = startMs - remindBeforeMs;
  if (isToldNow) return dueMs - noReminderAfterNewsMs >= nowMs ? 'before' : null;
  if (dueMs > nowMs) return 'before';
  return nowMs - dueMs > missedAfterMs ? null : 'now';
}

/** @returns the moments at which people are told, in their order. */
function listMoments(plan: IDowntimeTellPlan): string[] {
  const { isNew, isTelling, nowMs, startMs, telling } = plan;
  const reminder = describeReminder(plan);
  const isStartToCome = startMs === null || startMs > nowMs;
  return [
    ...(isTelling ? [isNew ? words.now : words.ofNewMessage] : []),
    ...(reminder === null ? [] : [words[reminder]]),
    ...(telling.isTellingStart && isStartToCome ? [words.start] : []),
    ...(telling.isTellingEnd ? [words.end] : []),
  ];
}

/**
 * Says who is told of a downtime and when, as the form stands.
 *
 * @param offer - how it stands; `null` when nobody can sign up.
 * @param plan - the form.
 * @param hasComponents - whether a component is chosen: before that nobody can be counted.
 * @returns the texts.
 */
export function describeDowntimeTold(
  offer: ITellOffer | null,
  plan: IDowntimeTellPlan,
  hasComponents: boolean,
): IDowntimeTold {
  if (offer === null) return { ...nothingTold, sentence: '' };
  const { count } = offer;
  if (count === null) return { ...nothingTold, sentence: off };
  if (!hasComponents) return { ...nothingTold, sentence: words.tickFirst };
  const moments = listMoments(plan);
  if (count === 0 || moments.length === 0) {
    const sentence = moments.length === 0 ? nobodyWill : words.willBeTold(count, moments);
    return { ...nothingTold, sentence };
  }
  const isIn = (moment: string, text: string): string => (moments.includes(moment) ? text : '');
  return {
    sentence: words.willBeTold(count, moments),
    now: isIn(words.now, words.steps.now(count)),
    before: isIn(words.before, words.steps.reminded(count)),
    start: isIn(words.start, words.steps.told),
    end: isIn(words.end, words.steps.told),
  };
}

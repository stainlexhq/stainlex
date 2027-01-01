import { clockTimes, isReminderAfterNews } from '@stainlex/status/preview';

import { tellWords } from './tell-words.js';
import type {
  IDowntimeNews,
  IDowntimeNewsParts,
  IDowntimeSpread,
  IDowntimeTellPlan,
  IDowntimeTold,
} from '../interfaces/i-downtime-telling.js';
import type { IAudienceGroup, ITellAudience } from '../interfaces/i-tell-audience.js';
import type { ITellChoiceState, ITellOffer } from '../interfaces/i-tell-offer.js';

/**
 * The words about who will be told (F50, task 1796). The server draws them with every form, and the script keeps them right while
 * somebody chooses: both take them from here.
 */

const { downtime: words, nobodyWill, off } = tellWords;
const { missedAfterMs, remindBeforeMs } = clockTimes;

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
 * @param toldComponentIds - of which people were told already: whoever follows one, or the whole page, is left out; `null` leaves
 *   nobody out.
 * @returns how many people; `null` when they cannot be counted here.
 */
export function countPeople(
  { groups, wholePageCount }: ITellAudience,
  componentIds: readonly string[],
  toldComponentIds: readonly string[] | null = null,
): number | null {
  const reachedCount = toldComponentIds === null ? wholePageCount : 0;
  const toldIds = toldComponentIds ?? [];
  if (componentIds.every((id) => toldIds.includes(id))) return reachedCount;
  const follows = (group: IAudienceGroup, ids: readonly string[]): boolean =>
    group.componentIds.some((id) => ids.includes(id));
  return groups === null
    ? null
    : groups
        .filter((group) => follows(group, componentIds) && !follows(group, toldIds))
        .reduce((sum, { count }) => sum + count, reachedCount);
}

/**
 * Finds what saving the form of a downtime has people told of, as the server does it: a new message also goes to whoever follows a
 * component that leaves with it, and a component that joins without one has its followers told of what the others know.
 *
 * @param values - what the form says.
 * @param seen - what it held at first; `null` for new downtime, and when nobody is to be told now.
 * @param spread - what a component that joins does; `null` when nobody was to hear of the downtime so far.
 * @returns it.
 */
export function findDowntimeNews(
  values: IDowntimeNewsParts,
  seen: IDowntimeNewsParts | null,
  spread: IDowntimeSpread | null,
): IDowntimeNews {
  const { componentIds } = values;
  const nothing = { hasNews: false, isJoining: false, componentIds, toldComponentIds: null };
  if (seen === null) return nothing;
  if (values.message !== '' && values.message !== seen.message) {
    const allIds = [...new Set([...seen.componentIds, ...componentIds])];
    return { ...nothing, hasNews: true, componentIds: allIds };
  }
  if (componentIds.every((id) => seen.componentIds.includes(id))) return nothing;
  // Nobody hears of it now, as if everybody had.
  if (spread === null) return { ...nothing, isJoining: true, toldComponentIds: componentIds };
  const { isWaiting, toldComponentIds } = spread;
  return {
    // What waits still was news when it was written.
    ...{ hasNews: !isWaiting, isJoining: true, toldComponentIds },
    componentIds: isWaiting
      ? [...new Set([...spread.componentIds, ...componentIds])]
      : componentIds,
  };
}

/** @returns whether the clock skips the reminder, because people hear of the downtime now or have just heard of it. */
function isReminderSkipped(plan: IDowntimeTellPlan, startMs: number): boolean {
  const { hasNews, isNew, isTelling, nowMs } = plan;
  const newsMs = isTelling && (isNew || hasNews) ? nowMs : plan.newsMs;
  return newsMs !== null && isReminderAfterNews(startMs, newsMs);
}

/** @returns whether a downtime that is saved now is still to be reminded of one hour before; as `DowntimeReminderService` does it. */
function describeReminder(plan: IDowntimeTellPlan): 'before' | 'now' | null {
  const { nowMs, startMs, telling } = plan;
  if (!telling.isReminding) return null;
  if (startMs === null) return 'before';
  if (isReminderSkipped(plan, startMs)) return null;
  const dueMs = startMs - remindBeforeMs;
  if (dueMs > nowMs) return 'before';
  return nowMs - dueMs > missedAfterMs ? null : 'now';
}

/** @returns the moments at which people are told once the form is saved, in their order. */
function listLaterMoments(plan: IDowntimeTellPlan): string[] {
  const { nowMs, startMs, telling } = plan;
  const reminder = describeReminder(plan);
  const isStartToCome = startMs === null || startMs > nowMs;
  return [
    ...(reminder === null ? [] : [words[reminder]]),
    ...(telling.isTellingStart && isStartToCome ? [words.start] : []),
    ...(telling.isTellingEnd ? [words.end] : []),
  ];
}

/** @returns the sentence for a component that joins: fewer people may hear of it now than are told later. */
function describeJoining(count: number, laterCount: number, laterMoments: string[]): string {
  if (count === laterCount) return words.willBeTold(count, [words.now, ...laterMoments]);
  const now = count === 0 ? [] : [words.willBeTold(count, [words.now])];
  const later = laterMoments.length === 0 ? [] : [words.willBeTold(laterCount, laterMoments)];
  const sentences = [...now, ...later];
  return sentences.length === 0 ? nobodyWill : sentences.join(' ');
}

/** @returns the sentence, and the moments that it names. */
function describeMoments(count: number, plan: IDowntimeTellPlan): readonly [string, string[]] {
  const { isJoining = false, isNew, isTelling, laterCount = count } = plan;
  const laterMoments = listLaterMoments(plan);
  if (isJoining && isTelling) {
    return [describeJoining(count, laterCount, laterMoments), laterMoments];
  }
  const now = isTelling ? [isNew ? words.now : words.ofNewMessage] : [];
  const moments = [...now, ...laterMoments];
  return [moments.length === 0 ? nobodyWill : words.willBeTold(count, moments), moments];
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
  const [sentence, moments] = describeMoments(count, plan);
  const laterCount = plan.laterCount ?? count;
  if (count === 0 && laterCount === 0) return { ...nothingTold, sentence };
  const isIn = (moment: string, text: string): string => (moments.includes(moment) ? text : '');
  return {
    sentence,
    now: isIn(words.now, words.steps.now(count)),
    before: isIn(words.before, words.steps.reminded(laterCount)),
    start: isIn(words.start, words.steps.told),
    end: isIn(words.end, words.steps.told),
  };
}

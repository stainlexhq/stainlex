import {
  EmergencyAction,
  type EmergencyFile,
  EventKind,
  type ISiteComponent,
  type ISiteEvent,
  type ISiteModel,
  pageWords,
  PublicEventState,
  toShellLine,
} from '@stainlex/status';

import { statusCommandWords } from '../constants/status-command-words.constant.js';

/** What a change is about, on the page as it is after it. */
export interface IStatusChangeSubject {
  /** The incident or the downtime; `null` for a component. */
  event: ISiteEvent | null;
  /** The components it names. */
  components: readonly ISiteComponent[];
}

/**
 * Finds what a change is about.
 *
 * @param file - the change.
 * @param page - the page after it.
 * @returns the event and the components.
 */
export function findChangeSubject(file: EmergencyFile, page: ISiteModel): IStatusChangeSubject {
  const event = page.events.find(({ id }) => id === file.incidentId) ?? null;
  const ids = new Set(
    file.action === EmergencyAction.setComponent
      ? [file.fields.componentId]
      : event?.components.map(({ componentId }) => componentId),
  );
  return { event, components: page.components.filter(({ id }) => ids.has(id)) };
}

/**
 * Says what readers see of a change.
 *
 * @param file - the change.
 * @param page - the page after it.
 * @param updateId - the update that came with it. Without the admin it has the id of the change.
 * @returns the lines.
 */
export function describeOnPage(
  file: EmergencyFile,
  page: ISiteModel,
  updateId: string | null = file.id,
): string[] {
  const { components, event } = findChangeSubject(file, page);
  const words = statusCommandWords;
  const text = event?.updates.find(({ id }) => id === updateId)?.text;
  const isIncident = event?.kind === EventKind.incident;
  return [
    ...(event === null ? [] : [`${event.name}: ${pageWords.eventStates[event.state]}`]),
    ...(text === undefined ? [] : [text]),
    ...components.map(
      ({ name, shownStatus }) => `${name}: ${pageWords.statuses[shownStatus].label}`,
    ),
    ...(isIncident ? [words.impact(pageWords.impacts[event.impact])] : []),
    words.overall(page.overallStatus),
  ];
}

/**
 * Says what a person must know after a change: what the page cannot tell, and what waits for the admin.
 *
 * @param file - the change.
 * @param page - the page after it.
 * @param waitingFileIds - the changes on record that are not on the page.
 * @returns the sentences.
 */
export function listChangeNotes(
  file: EmergencyFile,
  page: ISiteModel,
  waitingFileIds: readonly string[],
): string[] {
  const words = statusCommandWords;
  const { event } = findChangeSubject(file, page);
  return [
    ...describeHiddenStatus(file, page),
    ...(isImpactUncertain(file) ? [words.impactUnknown] : []),
    ...(event?.state === PublicEventState.scheduled ? [words.startsByHand] : []),
    ...(event?.state === PublicEventState.inProgress ? [words.endsByHand] : []),
    ...(waitingFileIds.length === 0 ? [] : [words.waiting(waitingFileIds.join(', '))]),
    `${words.nobodyTold} ${words.adminBack}`,
  ];
}

/**
 * Lists the commands that go on from a change.
 *
 * @param file - the change.
 * @param page - the page after it.
 * @param placeArguments - what names the same store or the same admin.
 * @returns the lines to paste into a shell; none when the matter is closed.
 */
export function listNextCommands(
  file: EmergencyFile,
  page: ISiteModel,
  placeArguments: readonly string[],
): string[] {
  const { event } = findChangeSubject(file, page);
  if (event?.resolvedAtMs !== null) return [];
  const toLine = (group: string, verb: string, ...options: readonly string[]): string =>
    toShellLine(...['stainlex', 'status', group, verb, event.id, ...options, ...placeArguments]);
  if (event.kind === EventKind.incident) {
    return [
      toLine('incident', 'update', '--message', 'What readers should know now'),
      toLine('incident', 'resolve'),
    ];
  }
  return event.state === PublicEventState.scheduled
    ? [toLine('downtime', 'start'), toLine('downtime', 'finish'), toLine('downtime', 'cancel')]
    : [toLine('downtime', 'finish')];
}

/**
 * Says so when a component does not show the status it was given.
 *
 * @param file - the change.
 * @param page - the page after it.
 * @returns the sentence, if there is one to say.
 */
export function describeHiddenStatus(file: EmergencyFile, page: ISiteModel): string[] {
  if (file.action !== EmergencyAction.setComponent) return [];
  const { componentId, status } = file.fields;
  const component = page.components.find(({ id }) => id === componentId);
  if (component === undefined || component.shownStatus === status) return [];
  const { label } = pageWords.statuses[component.shownStatus];
  return [statusCommandWords.shownOtherwise(component.name, label)];
}

/** @returns whether a change may have moved the impact of an incident that somebody had set by hand. */
function isImpactUncertain({ action, fields }: EmergencyFile): boolean {
  const isFollowing = action === EmergencyAction.addUpdate || action === EmergencyAction.resolve;
  return isFollowing && 'components' in fields && (fields.components ?? []).length > 0;
}

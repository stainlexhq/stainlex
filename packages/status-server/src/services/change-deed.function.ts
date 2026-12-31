import {
  ChangeTargetKind,
  type ComponentStatus,
  ConflictDecision,
  type IChangeRecord,
  importActions,
  IncidentState,
  pageWords,
  restoreActions,
} from '@stainlex/status';

import { formatCount } from '../browser/format-count.js';
import { changeLogFields } from '../constants/change-log-fields.constant.js';
import { changeLogWords as words } from '../constants/change-log-words.constant.js';
import { openIncidentStates } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { memberActions } from '../constants/member-actions.constant.js';
import { subscriberActions } from '../constants/subscriber-actions.constant.js';
import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import type { MemberRole } from '../enums/member-role.enum.js';
import type { IChangeDeed } from '../interfaces/i-change-deed.js';
import type { IChangedThing } from '../interfaces/i-changed-thing.js';

const { incidentDeeds, downtimeDeeds, members: memberDeeds } = words;

/** What an update did to an incident that readers did not see before it, by its new state. */
const draftDeeds: ReadonlyMap<string, IChangeDeed> = new Map([
  [IncidentState.draft, incidentDeeds.draftChanged],
  [IncidentState.withdrawn, incidentDeeds.withdrawn],
  [IncidentState.dismissed, incidentDeeds.dismissed],
]);

/** What an update did to downtime, by its new state. */
const downtimeUpdateDeeds: ReadonlyMap<string, IChangeDeed> = new Map([
  [IncidentState.completed, downtimeDeeds.finished],
  [IncidentState.cancelled, downtimeDeeds.cancelled],
]);

/** What was done to an incident or downtime, where its state does not matter. */
const incidentActionDeeds: ReadonlyMap<string, IChangeDeed> = new Map<string, IChangeDeed>([
  ['editUpdate', incidentDeeds.corrected],
  ['delete', incidentDeeds.deleted],
  ['withdrawPostmortem', incidentDeeds.postmortemWithdrawn],
  [restoreActions.takeBack, words.tookBack],
]);

/** What was done to the page, but for a change of its fields. */
const pageDeeds: ReadonlyMap<string, IChangeDeed> = new Map<string, IChangeDeed>([
  ['create', words.setUp],
  ['order', words.ordered],
  [importActions.groups, words.importedGroups],
  [importActions.components, words.importedComponents],
  [importActions.days, words.importedDays],
  [importActions.incidents, words.importedIncidents],
  [importActions.downtimes, words.importedDowntimes],
  [importActions.spans, words.importedSpans],
  [importActions.templates, words.importedTemplates],
  ['orderLinkedPages', words.orderedHubPages],
  ['renameLinkedPageGroup', words.renamedHubGroup],
  [restoreActions.restore, words.restored],
  [restoreActions.takeBack, words.tookPageBack],
  [restoreActions.confirm, words.lookedAt],
]);

/** What was done to people and keys, where the role does not matter. */
const accountDeeds: ReadonlyMap<string, IChangeDeed> = new Map<string, IChangeDeed>([
  [memberActions.join, memberDeeds.join],
  [memberActions.addSignInMethod, memberDeeds.addSignInMethod],
  [memberActions.switchOff, memberDeeds.switchOffMember],
  [memberActions.letBackIn, memberDeeds.letMemberBackIn],
  [memberActions.endSessions, memberDeeds.endSessions],
  [memberActions.makeKey, memberDeeds.makeKey],
  [memberActions.endKey, memberDeeds.endKey],
  [signInLinkRules.makeAction, memberDeeds.makeSignInLink],
  [signInLinkRules.useAction, memberDeeds.useSignInLink],
]);

/** @returns what a change wrote into a field; empty when it left it alone. */
function readWritten({ writtenTexts }: IChangeRecord, field: string): string {
  return writtenTexts.find(({ name }) => name === field)?.text ?? '';
}

/**
 * Finds the fields that a change gave another value.
 *
 * @param change - the change.
 * @returns their names. A form can send a field as it was, and that is no change.
 */
export function listChangedFields({ writtenTexts, replacedTexts }: IChangeRecord): string[] {
  const written = new Map(writtenTexts.map(({ name, text }) => [name, text]));
  return replacedTexts
    .filter(({ name, text }) => written.has(name) && written.get(name) !== text)
    .map(({ name }) => name);
}

/** @returns the changed fields in words, such as `the name and the description`; empty for none that people may read. */
function describeFields(change: IChangeRecord): string {
  const fields = changeLogFields[change.target.kind];
  const names = listChangedFields(change).flatMap((name) => fields.get(name)?.what ?? []);
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(new Set(names));
}

/** @returns what a change of the fields did, in the words for one kind of thing. */
function describeFieldChange(
  change: IChangeRecord,
  describe: (what: string) => IChangeDeed,
  unchanged: IChangeDeed = words.savedAsItWas,
): IChangeDeed {
  const what = describeFields(change);
  return what === '' ? unchanged : describe(what);
}

function describeNewIncident(state: string): IChangeDeed {
  if (state === String(IncidentState.draft)) {
    return incidentDeeds.drafted;
  }
  return state === String(IncidentState.resolved)
    ? incidentDeeds.addedPast
    : incidentDeeds.reported;
}

/** @returns what an update did. The one that published its draft has the time of that. */
function describeIncidentUpdate(
  { atMs }: IChangeRecord,
  thing: IChangedThing | undefined,
  state: string,
): IChangeDeed {
  const isResolved = state === String(IncidentState.resolved);
  if (thing?.draftPublishedAt === atMs) {
    return isResolved ? incidentDeeds.publishedPast : incidentDeeds.published;
  }
  if (isResolved) {
    return incidentDeeds.resolved;
  }
  const openState = openIncidentStates.find((candidate) => String(candidate) === state);
  const postedDeed =
    openState === undefined
      ? incidentDeeds.posted
      : { ...incidentDeeds.posted, after: words.toState(incidentWords.states[openState] ?? '') };
  return draftDeeds.get(state) ?? postedDeed;
}

/** @returns what an update did to downtime. One that is running says so in each update, so only a press on "Start now" has no text. */
function describeDowntimeUpdate(change: IChangeRecord, state: string): IChangeDeed {
  const isStart =
    state === String(IncidentState.inProgress) && readWritten(change, 'message') === '';
  return isStart ? downtimeDeeds.started : (downtimeUpdateDeeds.get(state) ?? downtimeDeeds.posted);
}

/** @returns what made an incident or a downtime. */
function describeOpening(state: string, isDowntime: boolean): IChangeDeed {
  if (!isDowntime) {
    return describeNewIncident(state);
  }
  return state === String(IncidentState.inProgress) ? downtimeDeeds.started : downtimeDeeds.planned;
}

/** @returns what a change of the fields did. The monitor gives a draft another title, and says what else fails, in one change. */
function describeIncidentChange(change: IChangeRecord, state: string): IChangeDeed {
  return state === String(IncidentState.draft)
    ? incidentDeeds.draftChanged
    : describeFieldChange(change, words.changed);
}

function describeIncident(change: IChangeRecord, thing: IChangedThing | undefined): IChangeDeed {
  const state = readWritten(change, 'state');
  const isDowntime = thing?.isDowntime === true;
  switch (change.action) {
    case 'create':
      return describeOpening(state, isDowntime);
    case 'addUpdate':
      return isDowntime
        ? describeDowntimeUpdate(change, state)
        : describeIncidentUpdate(change, thing, state);
    case 'publishPostmortem':
      return change.replacedTexts.length === 0
        ? incidentDeeds.postmortemPublished
        : incidentDeeds.postmortemCorrected;
    default:
      return incidentActionDeeds.get(change.action) ?? describeIncidentChange(change, state);
  }
}

/**
 * Says whether all a change did was to set the status of a component. Its sentence names the old one already.
 *
 * @param change - the change.
 * @returns whether it is so.
 */
export function isStatusChange(change: IChangeRecord): boolean {
  return listChangedFields(change).join(' ') === 'ownStatus';
}

function describeComponent(change: IChangeRecord): IChangeDeed {
  if (change.action === 'create') {
    return words.added;
  }
  if (change.action === 'archive') {
    return words.archived;
  }
  if (isStatusChange(change)) {
    const [from, to] = [change.replacedTexts, change.writtenTexts].map((texts) => {
      const status = texts.find(({ name }) => name === 'ownStatus')?.text as ComponentStatus;
      return pageWords.statuses[status].label;
    });
    return words.setStatus(from ?? '', to ?? '');
  }
  return describeFieldChange(change, words.changed);
}

function describeGroup(change: IChangeRecord): IChangeDeed {
  if (change.action === 'create') {
    return words.addedGroup;
  }
  return change.action === 'delete'
    ? words.deletedGroup
    : describeFieldChange(change, words.changedGroup);
}

function describePage(change: IChangeRecord): IChangeDeed {
  return (
    pageDeeds.get(change.action) ??
    describeFieldChange(change, words.changedPage, words.savedPageAsItWas)
  );
}

/** What was done to a line of the status hub: its fields are not shown in the log. */
const hubPageDeeds: ReadonlyMap<string, IChangeDeed> = new Map<string, IChangeDeed>([
  ['add', words.addedHubPages],
  ['remove', words.removedHubPage],
]);

function describeHubPage({ action }: IChangeRecord): IChangeDeed {
  return hubPageDeeds.get(action) ?? words.changedHubPage;
}

function describeAccount(change: IChangeRecord): IChangeDeed {
  const role = readWritten(change, 'role') as MemberRole;
  if (change.action === memberActions.add) {
    return memberDeeds.addMember(role);
  }
  if (change.action === memberActions.rename) {
    const describe =
      change.actor.id === change.target.id ? memberDeeds.renameSelf : memberDeeds.rename;
    return describe(readWritten(change, 'oldName'));
  }
  return change.action === memberActions.changeRole
    ? memberDeeds.changeRole(role)
    : (accountDeeds.get(change.action) ?? words.savedAsItWas);
}

function describeSettledConflict({ action }: IChangeRecord): IChangeDeed {
  return action === String(ConflictDecision.discard) ? words.discarded : words.settledByHand;
}

function describeTemplate(change: IChangeRecord): IChangeDeed {
  if (change.action === 'create') {
    return words.addedTemplate;
  }
  return change.action === 'delete'
    ? words.deletedTemplate
    : describeFieldChange(change, words.changedTemplate);
}

/** What was done to a subscriber. */
const subscriberDeeds: ReadonlyMap<string, IChangeDeed> = new Map<string, IChangeDeed>([
  [subscriberActions.invite, words.invitedSubscriber],
  [subscriberActions.changeScope, words.changedSubscriber],
  [subscriberActions.delete, words.deletedSubscriber],
  [subscriberActions.putBack, words.putSubscriberBack],
]);

function describeSubscriber(change: IChangeRecord): IChangeDeed {
  const { action } = change;
  const readCount = (field: string): string => formatCount(Number(readWritten(change, field)));
  if (action === subscriberActions.export) return words.exportedSubscribers(readCount('count'));
  if (action === subscriberActions.import) {
    return words.importedSubscribers(readCount('count'), readCount('askedCount'));
  }
  return subscriberDeeds.get(action) ?? words.savedAsItWas;
}

/** What puts the changes of each kind of thing into words. */
const describers: Record<
  ChangeTargetKind,
  (change: IChangeRecord, thing: IChangedThing | undefined) => IChangeDeed
> = {
  [ChangeTargetKind.incident]: describeIncident,
  [ChangeTargetKind.component]: describeComponent,
  [ChangeTargetKind.componentGroup]: describeGroup,
  [ChangeTargetKind.page]: describePage,
  [ChangeTargetKind.member]: describeAccount,
  [ChangeTargetKind.apiToken]: describeAccount,
  [ChangeTargetKind.emergencyFile]: describeSettledConflict,
  [ChangeTargetKind.linkedPage]: describeHubPage,
  [ChangeTargetKind.template]: describeTemplate,
  [ChangeTargetKind.subscriber]: describeSubscriber,
};

/**
 * Says what a change did, in plain words (F50, design appendix §D, screen 9).
 *
 * @param change - the change.
 * @param thing - what it was about; `undefined` when nothing is known of it any more.
 * @returns the words around the name of the thing.
 */
export function describeDeed(change: IChangeRecord, thing: IChangedThing | undefined): IChangeDeed {
  return describers[change.target.kind](change, thing);
}

import type { IChangeDeed } from '../interfaces/i-change-deed.js';
import { MemberRole } from '../enums/member-role.enum.js';

/** A role with its article, in a sentence. */
const rolesInSentence: Readonly<Record<MemberRole, string>> = {
  [MemberRole.viewer]: 'a viewer',
  [MemberRole.editor]: 'an editor',
  [MemberRole.owner]: 'an owner',
};

const deleted: IChangeDeed = { before: 'deleted' };
const posted: IChangeDeed = { before: 'posted an update to' };
const corrected: IChangeDeed = { before: 'corrected an update of' };

/** What was done to an incident. */
const incidentDeeds = {
  reported: { before: 'reported' },
  addedPast: { before: 'added the past incident' },
  drafted: { before: 'prepared the draft' },
  published: { before: 'published the draft' },
  publishedPast: { before: 'published', after: 'as a past incident' },
  withdrawn: { before: 'withdrew the draft', after: ', because the checks pass' },
  dismissed: { before: 'dismissed the draft' },
  draftChanged: { before: 'changed the draft' },
  resolved: { before: 'resolved' },
  postmortemPublished: { before: 'published the postmortem of' },
  postmortemCorrected: { before: 'corrected the postmortem of' },
  postmortemWithdrawn: { before: 'took back the postmortem of' },
  ...{ posted, corrected, deleted },
} satisfies Record<string, IChangeDeed>;

/** What was done to planned downtime, in the words of its buttons. */
const downtimeDeeds = {
  planned: { before: 'planned' },
  started: { before: 'started' },
  finished: { before: 'finished' },
  cancelled: { before: 'cancelled' },
  ...{ posted, corrected, deleted },
} satisfies Record<string, IChangeDeed>;

/** Every fixed word of the change log (F50, design appendix §D, screen 9; look guide §9). */
export const changeLogWords = {
  title: 'Change log',
  about: 'Changes to',
  show: 'Show',
  today: 'Today',
  nothing: 'Nothing of this kind was changed yet.',
  nothingOlder: 'There is nothing older.',
  older: 'Older changes',
  newest: 'Newest changes',
  before: 'What stood there before',
  whatWasDeleted: 'What was deleted',
  none: 'None',
  yes: 'Yes',
  no: 'No',
  anImage: 'Another image',
  gone: 'something that is gone',
  apiKey: (name: string): string => `The API key ${name}`,
  /** For a person who does something to their own account. */
  themselves: 'themselves',
  incidentDeeds,
  downtimeDeeds,
  toState: (state: string): string => `(${state})`,
  changed: (what: string): IChangeDeed => ({ before: `changed ${what} of` }),
  changedGroup: (what: string): IChangeDeed => ({ before: `changed ${what} of the group` }),
  changedPage: (what: string): IChangeDeed => ({
    before: `changed ${what} of the page`,
    isAlone: true,
  }),
  savedAsItWas: { before: 'saved', after: 'as it was' },
  savedPageAsItWas: { before: 'saved the settings as they were', isAlone: true },
  added: { before: 'added' },
  archived: { before: 'archived' },
  setStatus: (from: string, to: string): IChangeDeed => ({
    before: 'set',
    after: `from ${from} to ${to}`,
  }),
  addedGroup: { before: 'added the group' },
  deletedGroup: { before: 'deleted the group' },
  addedTemplate: { before: 'added the template' },
  changedTemplate: (what: string): IChangeDeed => ({ before: `changed ${what} of the template` }),
  deletedTemplate: { before: 'deleted the template' },
  settledByHand: { before: 'did by hand a change to', after: 'that was made without the admin' },
  discarded: { before: 'discarded a change to', after: 'that was made without the admin' },
  /** For a change of which nobody can tell what it was about. */
  thePage: 'the page',
  setUp: { before: 'set up the page', isAlone: true },
  importedGroups: { before: 'brought over groups of components', isAlone: true },
  importedComponents: { before: 'brought over components', isAlone: true },
  importedDays: { before: 'brought over the uptime of past days', isAlone: true },
  importedIncidents: { before: 'brought over incidents', isAlone: true },
  importedDowntimes: { before: 'brought over planned downtime', isAlone: true },
  importedSpans: { before: 'brought over what components showed', isAlone: true },
  importedTemplates: { before: 'brought over templates', isAlone: true },
  ordered: { before: 'changed the order of the components', isAlone: true },
  addedHubPages: { before: 'added pages to the status hub', isAlone: true },
  changedHubPage: { before: 'changed a page of the status hub', isAlone: true },
  removedHubPage: { before: 'removed a page from the status hub', isAlone: true },
  orderedHubPages: { before: 'changed the order of the status hub', isAlone: true },
  renamedHubGroup: { before: 'renamed a group of the status hub', isAlone: true },
  restored: { before: 'restored the page from a backup', isAlone: true },
  lookedAt: { before: 'looked at the restored page, and let it go on', isAlone: true },
  tookPageBack: { before: 'took components back from the public page', isAlone: true },
  tookBack: { before: 'took', after: 'back from the public page' },
  invitedSubscriber: { before: 'added the subscriber', after: ', who is asked to confirm' },
  changedSubscriber: { before: 'changed what the subscriber', after: 'gets' },
  deletedSubscriber: { before: 'deleted the subscriber' },
  /** @returns what is said of a download of everybody. */
  exportedSubscribers: (count: string): IChangeDeed => ({
    before: `downloaded the list of all subscribers (${count})`,
    isAlone: true,
  }),
  /** @returns what is said of an import of subscribers, and of how many of them are asked first. */
  importedSubscribers: (count: string, askedCount: string): IChangeDeed => ({
    before: `imported subscribers (${count}${askedCount === '0' ? '' : `, ${askedCount} to be asked first`})`,
    isAlone: true,
  }),
  putSubscriberBack: { before: 'put the subscriber', after: 'back' },
  members: {
    join: { before: 'signed in for the first time, and is a new member', isAlone: true },
    addSignInMethod: { before: 'got one more way to sign in', isAlone: true },
    useSignInLink: { before: 'signed in with a link from the server', isAlone: true },
    makeSignInLink: { before: 'made a sign-in link for' },
    addMember: (role: MemberRole): IChangeDeed => ({
      before: 'added',
      after: `as ${rolesInSentence[role]}`,
    }),
    rename: (oldName: string): IChangeDeed => ({
      before: 'changed the name of',
      after: `(before: ${oldName})`,
    }),
    renameSelf: (oldName: string): IChangeDeed => ({
      before: `changed their own name (before: ${oldName})`,
      isAlone: true,
    }),
    changeRole: (role: MemberRole): IChangeDeed => ({
      before: 'made',
      after: rolesInSentence[role],
    }),
    switchOffMember: { before: 'switched off' },
    letMemberBackIn: { before: 'let', after: 'back in' },
    endSessions: { before: 'signed', after: 'out on every device' },
    makeKey: { before: 'made the API key' },
    endKey: { before: 'ended the API key' },
  },
} as const;

/** @returns a count of components, such as `1 component`. */
function countComponents(count: number): string {
  return `${count} ${count === 1 ? 'component' : 'components'}`;
}

/** Every fixed word of the components' screens (F50, design appendix §D, screen 6; look guide §9). */
export const componentWords = {
  countComponents,
  soon: 'It is on the page in about a minute.',
  keepIt: 'Keep it',
  leaveMineOut: 'Leave mine out',
  yours: 'Your version',
  onPageNow: 'On the page now',
  readersSee: 'Readers will see',
  signInFirst:
    'This needs a sign-in from the last hour. Sign out, sign in again, then come back here.',
  fields: {
    name: 'Name',
    description: 'Description',
    descriptionHint: 'One short line under the name. You can leave it empty.',
    group: 'Group',
    noGroup: 'No group',
    status: 'Status',
    startDate: 'First day that counts, like 10 Jan 2027',
    startDateLabel: 'First day that counts',
    startDateHint:
      'Uptime is worked out from this day on. Days before it was added here count as working.',
    startDateNone: 'The day it was added',
    uptime: 'Uptime',
    uptimeShown: 'Show its uptime on the page',
    yes: 'Shown on the page',
    no: 'Not shown',
    nothing: 'None',
  },
  errors: {
    nameMissing: 'Give it a name.',
    nameTooLong: 'The name is longer than 255 characters. Shorten it.',
    descriptionTooLong: 'The description is longer than 1,000 characters. Shorten it.',
    groupGone: 'This group was deleted. Choose another one.',
    dayToCome: (day: string): string =>
      `${day} is still to come. Write a day that has passed, with its year.`,
    dayTwoReadings: 'This date can be read in two ways. Write it like 10 Jan 2027.',
    dayAfterDowntime:
      'There is downtime on record before this day. Choose a day before that downtime.',
  },
  list: {
    title: 'Components',
    changeOrder: 'Change the order',
    onPage: 'On the page',
    withoutGroup: 'Without a group',
    groupDetails: 'Group details',
    groupEmpty: 'No components yet. Readers see the group once it has one.',
    empty: 'There are no components yet. A component is a part of your service that can fail.',
    statusOf: (name: string): string => `Status of ${name}`,
    set: 'Set',
    setStatusOf: (name: string): string => ` the status of ${name}`,
    from: 'from',
    byHand: 'set by hand',
    explanation:
      'Choose a status, then press Set. It is on the page in about a minute, and no incident is opened. To tell readers what is going on, ',
    reportInstead: 'report a problem',
    addComponent: 'Add a component',
    addComponentWill: 'It is on the page in about a minute, as Operational.',
    addComponentButton: 'Add component',
    addGroup: 'Add a group',
    addGroupWill: 'You choose its components next.',
    addGroupButton: 'Add group',
  },
  order: {
    title: 'Change the order',
    done: 'Done',
    page: 'The page',
    explanation: 'Each move is saved at once, and is on the page in about a minute.',
    dragHint: ' You can also drag a line with the mouse.',
    up: 'Move up',
    down: 'Move down',
    place: (place: number, count: number): string => `${place} of ${count}`,
    subject: 'the order',
    outdated: 'The list has changed in the meantime.',
    notMoved: (name: string): string => `${name} was not moved. This is the order now.`,
    nothingToOrder: 'There is nothing to put in order yet.',
  },
  component: {
    setStatus: 'Set status',
    setStatusWill: 'It is on the page in about a minute, and no incident is opened.',
    setAnyway: 'Set it anyway',
    details: 'Details',
    save: 'Save',
    saveAnyway: 'Save it anyway',
    saveWill: 'It is on the page in about a minute.',
    claimed: (status: string): string => `The page shows ${status} because of`,
    claimedRule: 'It shows the worse of that and what you set here.',
    archive: 'Archive this component',
    archiveQuestion: (name: string): string => `Archive ${name}?`,
    archiveText:
      'It leaves the page for good, and cannot be brought back. Past incidents still name it.',
    archiveNamed: 'It is named by what is open now:',
    archiveNamedText: 'That stays open, and goes on naming it.',
    archiveIt: 'Archive it',
    archiveAsk: (name: string): string => `${name} is not archived yet.`,
    archiveAskText: 'An open incident names it. Read the question below, then decide.',
    notArchived: 'It is not archived. Look at it, then decide again.',
  },
  group: {
    components: 'Components in this group',
    componentsHint:
      'A component is in one group at most. Ticking it here takes it out of the other.',
    inGroup: (name: string, group: string): string => `${name} (in ${group})`,
    noComponents: 'There are no components yet.',
    delete: 'Delete this group',
    deleteQuestion: (name: string): string => `Delete ${name}?`,
    deleteText: (count: number): string =>
      count === 0
        ? 'It has no components. It cannot be brought back.'
        : `Its ${countComponents(count)} stay on the page, without a group and after everything else. The group cannot be brought back.`,
    deleteIt: 'Delete it',
    notDeleted: 'It is not deleted. Look at it, then decide again.',
  },
  done: {
    statusSet: (name: string, status: string): string => `${name}: ${status}.`,
    statusSetText: 'It is on the page in about a minute. No incident was opened.',
    statusHeld: (status: string): string =>
      `The page goes on showing ${status}, because something open says so.`,
    saved: 'Saved.',
    added: (name: string): string => `${name} is added.`,
    addMore: 'Add a description',
    archived: (name: string): string => `${name} is archived.`,
    archivedText: 'It leaves the page in about a minute.',
    groupAdded: (name: string): string => `${name} is added.`,
    groupAddedText: 'Tick its components below. Readers see the group once it has one.',
    groupDeleted: 'The group is deleted.',
    groupDeletedText: 'Its components stay on the page, without a group.',
  },
};

/** The sentences the commands that change the status page print (F50, design part 1 §5.4). */
export const statusCommandWords = {
  refusals: {
    adminNeeded:
      'This version of stainlex changes the page only without the admin. Add --without-admin, or make the change in the admin.',
    flagNeedsNoAdmin: '--store and --drill go with --without-admin.',
    tell: '--tell needs the admin, which has the list of your subscribers. Without the admin nobody is emailed. Leave --tell out.',
    nothingToChange: 'Say what to change: --start, --for, --extend or --message.',
    nothingToAdd: 'Say what is new: --message, --state or --component.',
    moveNeedsNoStore: '--to names the new store itself. Leave --store out.',
    moveNeedsAddress:
      'Moving the page without the admin copies it from its publishTo or its publicUrl, and neither is set.',
    storeMissing: 'Name the store with --store, such as --store s3://acme-status.',
    componentUnknown: (typed: string, names: string): string =>
      `The page has no component "${typed}". It has: ${names}.`,
    componentAmbiguous: (typed: string, names: string): string =>
      `Several components are called "${typed}". Use an id: ${names}.`,
    noComponents: 'The page has no components.',
    statusMissing: (typed: string, statuses: string): string =>
      `"${typed}" needs a status, like "${typed}=major outage". The statuses are: ${statuses}.`,
    statusUnknown: (typed: string, statuses: string): string =>
      `"${typed}" is not a status. The statuses are: ${statuses}.`,
    stateUnknown: (typed: string, states: string): string =>
      `"${typed}" is not a state of an open incident. The states are: ${states}.`,
    eventUnknown: (typed: string, kind: string, events: string): string =>
      `The page has no ${kind} "${typed}". ${events}`,
    eventNotNamed: (kind: string, events: string): string =>
      `Name the ${kind} by its id. ${events}`,
    eventsOpen: (events: string): string => `Open now: ${events}.`,
    noneOpen: 'Nothing is open.',
  },
  kinds: { incident: 'incident', maintenance: 'downtime' },
  published: (address: string): string => `Published. Readers see it at ${address}`,
  impact: (impact: string): string => `Impact: ${impact}`,
  overall: (status: string): string => `The whole page: ${status}`,
  dryRun: 'Nothing was written. Readers would see:',
  drill: 'This was a drill. Readers see nothing of it.',
  drillWould: 'Without --drill the command would write to the store:',
  drillKey: (key: string): string =>
    `It wrote only ${key}, the time of this drill, so your key may write to the store.`,
  drillPage: 'Readers would see:',
  nobodyTold: 'Nobody was emailed.',
  adminBack:
    'When the admin is back, it takes this change in by itself. Do not make it there a second time.',
  impactUnknown:
    'The impact follows from the components. If somebody in your team had set it by hand, the page does not tell, and the admin brings theirs back.',
  shownOtherwise: (name: string, status: string): string =>
    `${name} still shows ${status}, because something that is open says so.`,
  startsByHand:
    'As long as the admin is down, this downtime does not start or end by itself. Use the commands below when it is time.',
  endsByHand:
    'As long as the admin is down, this downtime does not end by itself. Use the command below when it is over.',
  waiting: (ids: string): string =>
    `Changes on record that do not fit the page, or cannot be read: ${ids}. They wait for a person in the admin.`,
  next: 'Next:',
  onRecord: 'Your change is on record. Do not run this command again, or it is made twice.',
  notShown: 'The page does not show it yet.',
  notFitting:
    'Somebody else changed the page at the same moment, and your change does not fit any more. It waits for a person in the admin. Look at the page.',
  overtaken: 'Others kept publishing at the same moment.',
  toShow: (line: string): string => `To show it, run: ${line}`,
  publish: {
    wouldWrite: (key: string): string => `Would write ${key}`,
    wouldDelete: (key: string): string => `Would delete ${key}`,
    nothingWritten: (store: string): string => `Nothing was written to ${store}.`,
    overtaken: (store: string): string =>
      `The page was not published to ${store}, because others kept publishing at the same moment. Run the command again.`,
    unchanged: (address: string): string => `The page at ${address} has every change on record.`,
    published: (place: string): string => `The page is published to ${place}`,
    plain:
      'It is without your own CSS, header and footer. When the admin is back, its next publishing brings them back, unless you clear those fields under Look and settings.',
    copied: (count: number, from: string): string =>
      `${String(count)} files were copied from ${from}.`,
    notCopied: 'Nothing was copied. The new store had the page already.',
    moved: (address: string): string =>
      `Now let ${address} show that store, and set publishTo in status.yml to it before the admin starts again.`,
  },
  willBeAt: (address: string): string => `It will be at ${address}`,
};

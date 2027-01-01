/** Every fixed word of Home (F50, design appendix §D, screen 1; look guide §9). */
export const homeWords = {
  title: 'Home',
  wrong: {
    title: 'Wrong now',
    nothing: 'Nothing is wrong',
    noIncidents: 'No open incidents',
    checksFailing: 'Checks are failing',
    failingChecks: (failing: number, count: number, time: string): string =>
      count === 1
        ? `Its check has failed since ${time}.`
        : `${failing} of ${count} checks ${failing === 1 ? 'has' : 'have'} failed since ${time}.`,
    failingOften: (time: string): string => `Its checks have failed again and again since ${time}.`,
    pageStillSays: (status: string): string => `The page still says ${status}.`,
    byHand: 'Set by hand. It stays so until somebody sets it back.',
  },
  publishing: {
    title: 'The public page',
    state: 'Not published yet',
    failing: (time: string): string => `Publishing has failed since ${time}.`,
    seen: (time: string): string => `Readers still see the page of ${time}.`,
    neverSeen: 'Readers cannot see the page yet.',
    again: 'It is tried again every minute.',
    reason: 'The last answer:',
  },
  strayFiles: {
    title: 'Files that are not from stainlex',
    text: (count: number): string =>
      count === 1
        ? 'There is one in the folder emergency/ of the public store. It was left alone.'
        : `There are ${String(count)} in the folder emergency/ of the public store. They were left alone.`,
    state: 'Look at this',
  },
  parts: {
    stopped: 'Not working',
    stoppedSince: (time: string): string => `It has not worked since ${time}.`,
    stoppedWhy: 'The log of the server says why.',
    off: 'Switched off',
    offText: 'Its setting in status.yml is wrong, or its secret is missing.',
    offWhy: 'The log of the server says which.',
    tellOwner: 'Tell an owner.',
  },
  waiting: {
    title: 'Waiting for you',
    titleForReader: 'Waiting for an editor',
    nothing: 'Nothing is waiting.',
  },
  /** After a decision about what was published without the admin. */
  untoldDone: {
    told: {
      title: 'People are being told.',
      text: 'It takes a few minutes until everybody has it.',
    },
    left: { title: 'Nobody is told.', text: 'The updates stay on the page.' },
  },
  planned: {
    title: 'Planned',
    nothing: 'Nothing is planned.',
    nothingElse: 'Nothing else is planned.',
    all: 'All downtime',
  },
  links: {
    title: 'Signed in with a link from the server',
    text: 'Whoever can open a terminal on the server can make such a link. If you do not know of one, ask who did.',
    log: 'Change log',
  },
  checklist: {
    title: 'Finish setting up',
    left: (left: number, count: number): string => `${String(left)} of ${String(count)} left`,
    owner: 'Add one more owner',
    ownerText: 'So that you are not the only one who can let people in.',
    ownerDone: 'A second owner',
    alerts: 'Get alerts for the team',
    alertsText:
      'By Slack or email, when something here stops working. Write teamAlerts into status.yml on the server, then start it again.',
    alertsDone: 'Alerts to the team',
    backups: 'Set up backups',
    backupsText:
      'There is no copy of your drafts, people and subscribers. Write backupTo into status.yml on the server, then start it again.',
    backupsDone: 'Backups',
    testEmail: 'Send a test email',
    testEmailText: 'Status updates by email stay off until it has passed once.',
    testEmailDone: 'Status updates by email',
  },
  system: {
    title: 'System',
    published: 'Page published',
    backedUp: 'Backup made',
    never: 'Not yet',
  },
} as const;

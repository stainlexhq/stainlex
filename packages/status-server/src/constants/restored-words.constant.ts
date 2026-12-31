/** The words of Home about a page that was restored from a backup (F50, design part 3 §16.2). */
export const restoredWords = {
  title: 'This page was restored from a backup',
  since: (time: string): string => `Restored ${time}.`,
  off: 'Until an owner has confirmed it here, no API key works, and only owners can sign in. Planned downtime neither starts nor ends by itself, and no email goes out to subscribers. Writing without the admin works all the same.',
  look: 'Look at the planned downtime, and at the people and the keys below: somebody who was removed after the backup is back, and so is a key that was ended. Switch off and end first what should be gone.',
  waiting: 'The public page has not been read yet. This panel has the button once it was.',
  leaversUnknown:
    'There is no backupTo in status.yml, so nobody can tell who left the emails after the backup. They get emails again after your press. If the backup came from a store, name it in status.yml and start the server again first. Whoever is still to be asked to confirm after an import is not asked any more, since they may have been.',
  leaversTakenOut:
    'Whoever left the emails after the backup is taken out again, as the store of the backups has it. After your press it is read once more, and no email goes out before that.',
  vanished:
    'The public page does not show these. Somebody may have deleted them after the backup, or wrote them here while the page went on without this database. Nothing is published until you decide: open and delete what should be gone, and readers see the rest after your press.',
  ownChanges: (count: number): string =>
    `${count === 1 ? 'A change was' : `${String(count)} changes were`} made here while the page went on without this database. The page has won, and does not show ${count === 1 ? 'it' : 'them'}. Look whether something is still needed, and write it again. The change log has the time and the person.`,
  silentDowntimes:
    'Planned downtime that came back from the public page has its emails switched off, since nobody can tell what subscribers have heard; switch on what you want them to get.',
  lostRecords:
    'Outages of these components since the backup may be missing or too long in their uptime, since the public page does not tell enough to take them back. If one is missing, add it as a past incident.',
  repeated:
    'It was restored before that too, and nobody confirmed it. What was written here before that restore, and is not on the page, is in the change log only.',
  changeLog: 'Open the change log',
  unknownPages: (count: number): string =>
    `The backup knows nothing of ${String(count)} older pages of incidents in the public store, or they were deleted in an old copy. They are deleted after your press. A newer backup may have them.`,
  button: 'I have looked. Go on',
  people: 'People, as the backup has them',
  keys: 'API keys, as the backup has them',
  noKeys: 'No key works.',
  key: (scope: string, maker: string | null, day: string): string =>
    maker === null ? `${scope}. Made ${day}.` : `${scope}. Made by ${maker}, ${day}.`,
} as const;

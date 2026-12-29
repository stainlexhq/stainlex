/** The words of Home about a page that was restored from a backup (F50, design part 3 §16.2). */
export const restoredWords = {
  title: 'This page was restored from a backup',
  since: (time: string): string => `Restored ${time}.`,
  off: 'Until an owner has confirmed it here, no API key works, and only owners can sign in. Planned downtime neither starts nor ends by itself, and no email goes out to subscribers. Writing without the admin works all the same.',
  look: 'Look at the planned downtime, and at the people and the keys below: somebody who was removed after the backup is back, and so is a key that was ended. Switch off and end first what should be gone.',
  waiting: 'The public page has not been read yet. This panel has the button once it was.',
  vanished:
    'The public page no longer shows these. Somebody may have deleted them after the backup. Nothing is published until you decide: open and delete what should be gone, and the rest is shown again after your press.',
  unknownPages: (count: number): string =>
    `The backup knows nothing of ${String(count)} older pages of incidents in the public store. They are deleted after your press. A newer backup may have them.`,
  button: 'I have looked. Go on',
  people: 'People, as the backup has them',
  keys: 'API keys, as the backup has them',
  noKeys: 'No key works.',
  key: (scope: string, maker: string | null, day: string): string =>
    maker === null ? `${scope}. Made ${day}.` : `${scope}. Made by ${maker}, ${day}.`,
} as const;

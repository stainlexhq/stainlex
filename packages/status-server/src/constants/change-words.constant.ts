import { ChangeActorKind } from '@stainlex/status';

/** Who made a change, where it was no person of the team. */
const actors: Record<ChangeActorKind, string> = {
  [ChangeActorKind.member]: 'Somebody',
  [ChangeActorKind.token]: 'An API key',
  [ChangeActorKind.monitor]: 'The monitor',
  [ChangeActorKind.clock]: 'The clock',
  [ChangeActorKind.emergency]: 'A command without the admin',
  [ChangeActorKind.import]: 'The import',
  [ChangeActorKind.host]: 'A command on the server',
};

/** What the admin says when a change is not saved because something else came first (F50, design part 1 §4.2). */
export const changeWords = {
  actors,
  changedByYou: (what: string): string => `You changed ${what} in another window.`,
  changedByOthers: (names: string, what: string): string =>
    `${names} changed ${what} while you were looking at it.`,
  changedBySomething: (what: string): string =>
    `Something about ${what} changed while you were looking at it.`,
  bothBelow: 'Your change is not saved. Both versions are below.',
  busyTitle: 'Other changes to the page came first.',
  busyText: 'Your change is not saved yet. Press the button again.',
  sentTwiceTitle: 'This form was sent before, with other values.',
  sentTwiceText:
    'Nothing was saved this time. Look at the values below, then press the button again.',
  goneTitle: 'It is not there any more',
  goneText: 'Somebody archived or deleted it in the meantime. Nothing was saved.',
};

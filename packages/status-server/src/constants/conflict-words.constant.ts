import { ConflictDecision, EmergencyAction } from '@stainlex/status';

/** What a change made without the admin was to do, by its action, with the name of what it was about. */
const titles: Record<EmergencyAction, (name: string) => string> = {
  [EmergencyAction.openIncident]: (name) => `The new incident ${name}`,
  [EmergencyAction.addUpdate]: (name) => `An update to ${name}`,
  [EmergencyAction.resolve]: (name) => `The end of ${name}`,
  [EmergencyAction.addDowntime]: (name) => `The new downtime ${name}`,
  [EmergencyAction.startDowntime]: (name) => `The start of ${name}`,
  [EmergencyAction.finishDowntime]: (name) => `The end of ${name}`,
  [EmergencyAction.cancelDowntime]: (name) => `The cancellation of ${name}`,
  [EmergencyAction.changeDowntime]: (name) => `New times for ${name}`,
  [EmergencyAction.setComponent]: (name) => `The status of ${name}`,
};

/** Every fixed word about a change made without the admin that did not fit (F50, design part 1 §5.4). */
export const conflictWords = {
  titles,
  unreadableTitle: 'A file that cannot be read',
  state: 'Conflict',
  written: (time: string): string => `Written without the admin, ${time}.`,
  seen: (time: string): string => `Found in the public store, ${time}.`,
  reason: (reason: string): string => `It was not added as it is, because ${reason}`,
  onPage: 'Readers see its text, and nothing else has changed.',
  notOnPage: 'Readers do not see it.',
  help: 'If it is still needed, do it yourself first. Then say so here.',
  whatItSays: 'What it says',
  open: 'Look at it',
  decisions: {
    [ConflictDecision.addedByHand]: 'I did it by hand',
    [ConflictDecision.discard]: 'Discard',
  },
  settledTitle: 'Settled.',
  settledText: 'It does not wait any more.',
} as const;

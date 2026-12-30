import { MailKind } from '../enums/mail-kind.enum.js';
import { toServiceName } from '../services/page-name.function.js';

/** @returns what a person is told of, such as `Larkmoor` or `Larkmoor: Webhooks, Payments API`. */
function toTopic(pageName: string, componentNames: readonly string[] | null): string {
  const service = toServiceName(pageName);
  return componentNames === null ? service : `${service}: ${componentNames.join(', ')}`;
}

/**
 * Every fixed word of the mails to subscribers (F50, task 1792; look guide §9), so that another language is another table.
 * The words of a state, a component and a time are the page's own, in `pageWords`: there is no second name for any of them.
 * A sentence whose words depend on a name is a function.
 */
export const mailWords = {
  /** What the subject of a mail about an event starts with, by its kind. */
  kinds: {
    [MailKind.newIncident]: 'New incident',
    [MailKind.update]: 'Update',
    [MailKind.resolved]: 'Resolved',
    [MailKind.planned]: 'Planned maintenance',
    [MailKind.reminder]: 'Reminder',
    [MailKind.begun]: 'Maintenance has begun',
    [MailKind.ended]: 'Maintenance is over',
    [MailKind.cancelled]: 'Cancelled',
  } satisfies Record<MailKind, string>,
  /** The state word of a reminder, which has no state of its own. */
  reminderState: 'Reminder',
  /** The first line of a reminder. */
  reminderLead: 'This planned maintenance starts soon.',
  /** The one button of a mail about an event. */
  viewEvent: 'View on the status page',

  facts: {
    started: 'Started',
    ended: 'Ended',
    starts: 'Starts',
    window: 'When',
    components: 'Components',
    component: (name: string, status: string): string => `${name} (${status})`,
  },

  updates: {
    earlier: 'Earlier updates',
    edited: 'edited',
    heading: (state: string, time: string): string => `${state}, ${time}`,
  },

  footer: {
    reason: (address: string, pageName: string, componentNames: readonly string[] | null): string =>
      `You get this because ${address} is signed up for status updates about ${toTopic(pageName, componentNames)}.`,
    manage: 'Change what you get',
    leave: 'Stop these updates',
  },

  confirm: {
    subject: (pageName: string): string =>
      `Confirm your status updates about ${toServiceName(pageName)}`,
    title: 'Confirm your status updates',
    request: (pageName: string): string =>
      `Someone signed this address up for status updates about ${toServiceName(pageName)}. To get them, open this page and confirm:`,
    button: 'Confirm',
    notYou:
      'If it was not you, ignore this mail. You get no updates, and the address is deleted after 7 days.',
  },
  manage: {
    subject: (pageName: string): string => `Your status updates about ${toServiceName(pageName)}`,
    title: 'Your status updates',
    request: (pageName: string): string =>
      `Somebody asked for the link to your status updates about ${toServiceName(pageName)}. Open this page to change them, to see what we keep about you, or to leave:`,
    button: 'Open your status updates',
    notYou: 'If it was not you, ignore this mail. Nothing changes.',
  },
  /** The test email of an owner (task 1793). */
  test: {
    subject: (pageName: string): string => `Test: status updates about ${toServiceName(pageName)}`,
    title: 'The test email is here',
    request: (pageName: string): string =>
      `Nothing is wrong. Copy the headers of this email, and paste them on the page that the button opens. Then status updates about ${toServiceName(pageName)} can go out.`,
    button: 'Paste the headers',
    notYou: 'If you did not ask for this test, ignore this email. Nothing changes.',
  },
};

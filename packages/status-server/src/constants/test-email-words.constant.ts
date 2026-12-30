import { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import type { IDoctorAdvice } from '../interfaces/i-doctor-finding.js';

/** What to say of a fault: a text, or one that names the domain of the sender. */
type FaultAdvice = (domain: string) => IDoctorAdvice;

/** What is wrong with the test email that arrived, each with the one thing to do about it. */
const faults: Readonly<Record<MailHeaderFault, FaultAdvice>> = {
  [MailHeaderFault.notHeaders]: () => ({
    problem: 'These are not the headers of an email.',
    nextStep:
      'Copy everything your mail program shows, from the first line on, and paste it again.',
  }),
  [MailHeaderFault.otherEmail]: () => ({
    problem: 'These are the headers of another email.',
    nextStep: 'Open the newest test email, and copy its headers.',
  }),
  [MailHeaderFault.leaveHeadersChanged]: () => ({
    problem: 'Your email provider removed or replaced the headers for unsubscribing.',
    nextStep: 'Switch off its own unsubscribe links, then send another test.',
  }),
  [MailHeaderFault.notSigned]: (domain) => ({
    problem: 'The email has no DKIM signature.',
    nextStep: `Switch on DKIM for ${domain} at your email provider, and add the DNS records it gives you. Then send another test.`,
  }),
  [MailHeaderFault.noVerdict]: () => ({
    problem:
      'This mailbox does not say whether the DKIM signature is right, or which one of several is.',
    nextStep:
      'Send another test, to a Gmail address. If this comes up again, have your email provider sign with one signature that covers both unsubscribe headers.',
  }),
  [MailHeaderFault.signatureInvalid]: (domain) => ({
    problem: 'The DKIM signature is not valid.',
    nextStep: `Compare the DKIM records of ${domain} in your DNS with those your email provider gives you. Then send another test.`,
  }),
  [MailHeaderFault.leaveHeadersNotSigned]: () => ({
    problem: 'The DKIM signature leaves out the headers for unsubscribing.',
    nextStep:
      'Ask your email provider to sign List-Unsubscribe and List-Unsubscribe-Post, or use one that does. Then send another test.',
  }),
};

/** Every fixed word of the screen "Email to subscribers" (F50, design appendix §D, the test email; look guide §9). */
export const testEmailWords = {
  title: 'Status updates by email',
  on: 'On',
  off: 'Off',
  whyOff: 'No status updates go out by email yet. Readers can sign up as soon as this has passed.',
  notSetUp: {
    title: 'Email is not set up yet.',
    text: 'Write email and subscriberUrl into status.yml on the server, then start it again.',
  },
  send: {
    title: 'Send yourself a test email',
    again: 'Send another test email',
    address: 'Your email address',
    addressHint: 'A Gmail or Outlook address is best: they show what we need.',
    addressError: 'This is not an email address. Write it like name@example.com.',
    consequence: 'One email goes to this address, and to nobody else.',
    button: 'Send the test email',
  },
  paste: {
    title: 'Paste the headers of the test email',
    where: (address: string, time: string): string =>
      `We sent it to ${address} at ${time}. If it is not there, look in the spam folder.`,
    how: 'Open the email and copy its headers:',
    programs: [
      ['Gmail', 'Three dots beside Reply, Show original, Copy to clipboard'],
      ['Outlook', 'Three dots, View, View message source, then copy all'],
      ['Apple Mail', 'View, Message, Raw Source, then copy all'],
    ],
    field: 'What you copied',
    fieldHint: 'Paste all of it. We look only at the headers, and keep none of it.',
    consequence: 'When all is right, status updates by email are switched on.',
    button: 'Check it',
  },
  sent: { title: 'The test email is on its way.', text: 'One more step, below.' },
  sentLate: {
    title: 'Your email provider has not answered yet.',
    text: 'The email may still come. If it does not, send another one.',
  },
  notSent: {
    title: 'The test email was not sent.',
    refused: (reason: string): string =>
      `Your email provider said: ${reason}. Check smtpUrl in status.yml, or its variable in .env, then start the server again.`,
    notNow: (reason: string): string =>
      `Your email provider said: ${reason}. Try again, or use another address.`,
  },
  passed: {
    title: 'The test has passed.',
    text: 'Status updates by email are switched on. The page has the sign-up in about a minute.',
    panel: 'All set',
    proof: (time: string): string =>
      `A test email passed on ${time}. You need another test only when you change the sender or the mail server.`,
  },
  alsoRight: 'Also put this right',
  faults,
} as const;

import type { IDoctorAdvice } from '../interfaces/i-doctor-finding.js';
import { restartText } from './doctor-words.constant.js';

/** The words of `status doctor` about mail (F50, design part 3 §16.1), which the screen of the test email says too. */
export const doctorMailWords = {
  login: {
    name: 'The login to the mail server',
    nextStep: 'Run doctor again. If it fails again, check email.smtpUrl in status.yml.',
    refused: (reason: string): IDoctorAdvice => ({
      problem: `No email can be sent. The mail server said: ${reason}`,
      nextStep: `Correct email.smtpUrl in status.yml, or its variable in .env, ${restartText}`,
    }),
  },
  records: {
    name: 'The records of the mail domain',
    nextStep: 'Run doctor again. If it fails again, check the DNS server of this machine.',
    noSpf: (domain: string): IDoctorAdvice => ({
      problem: `${domain} has no SPF record, so mailboxes may refuse your emails.`,
      nextStep: `Add the SPF record that your email provider gives you to the DNS of ${domain}, as TXT.`,
    }),
    manySpf: (domain: string): IDoctorAdvice => ({
      problem: `${domain} has more than one SPF record, so none of them counts.`,
      nextStep: 'Join them into one TXT record that begins with v=spf1.',
    }),
    noDmarc: (domain: string): IDoctorAdvice => ({
      problem: `${domain} has no DMARC record, so mailboxes may refuse your emails.`,
      nextStep: `Add a TXT record named _dmarc.${domain} to the DNS, with the text v=DMARC1; p=none`,
    }),
    unknown: (domain: string): string => `The DNS did not answer for ${domain}.`,
  },
  limit: {
    name: 'The daily limit of the mail provider',
    nextStep: 'First do what is said about the database, then run doctor again.',
    low: (peopleCount: number, perDay: number): IDoctorAdvice => ({
      problem: `One update goes to ${String(peopleCount)} people, but your email provider takes only ${String(perDay)} emails a day.`,
      nextStep: `Ask your provider for a higher limit, write it as email.perDay into status.yml, ${restartText}`,
    }),
    unknown: {
      problem: 'Nobody has written down how many emails your provider takes in a day.',
      nextStep: `Look it up at your provider, write it as email.perDay into status.yml, ${restartText}`,
    },
  },
  test: {
    name: 'The test email',
    nextStep: 'First do what is said about the database, then run doctor again.',
    notPassed: (screenUrl: string): IDoctorAdvice => ({
      problem: 'No test email has passed yet, so nobody can sign up or is sent anything.',
      nextStep: `Send one, and paste its headers: ${screenUrl}`,
    }),
  },
};

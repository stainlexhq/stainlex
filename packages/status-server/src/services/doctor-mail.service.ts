import { DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  type IStatusReader,
  StatusMailVerdict,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';

import { doctorMailWords as words } from '../constants/doctor-mail-words.constant.js';
import { doctorWords } from '../constants/doctor-words.constant.js';
import { testEmailPath } from '../constants/test-email-path.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorAdvice, IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorMailSources } from '../interfaces/i-doctor-mail-sources.js';
import { toSenderAddress } from './mail-sender.function.js';
import { SendSwitchService } from './send-switch.service.js';

const { error, note, warning } = DiagnosticSeverity;

/** How many people one update to everybody goes to. */
interface IPeopleCountRow {
  peopleCount: number;
}

/** @returns a check that could not be made is no fault of the mail. */
function toFailure(nextStep: string): IDoctorCheck['failure'] {
  return { code: 'Status/CheckNotMade', severity: note, nextStep };
}

/** @returns the domain with those above it, but for a last label alone: a DMARC record of any of them counts (RFC 7489 §6.6.3). */
function listDomains(domain: string): string[] {
  const labels = domain.split('.');
  return labels.slice(0, -1).map((_label, index) => labels.slice(index).join('.'));
}

/** @returns the finding that something keeps mailboxes from trusting the sender. */
function toSenderFinding(advice: IDoctorAdvice): IDoctorFinding {
  return { code: 'Status/SenderNotVerified', severity: error, ...advice };
}

/**
 * The checks of `status doctor` about mail (F50, design part 2 §10.2 and part 3 §16.1): the login, the DNS records of the
 * sending domain, the provider's daily limit, and whether a test email has passed. To learn of any of them in an outage would
 * be too late.
 */
export class DoctorMailService implements IDoctorPart {
  /** @param sources - `status.yml`, the DNS, the mail server and the database. */
  constructor(private readonly sources: IDoctorMailSources) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { checkMailLogin } = this.sources;
    const { login, test } = words;
    const loginCheck: IDoctorCheck[] =
      checkMailLogin === undefined
        ? []
        : [
            {
              name: login.name,
              failure: toFailure(login.nextStep),
              run: () => this.checkLogin(checkMailLogin),
            },
          ];
    const testCheck: IDoctorCheck[] = this.isForSubscribers()
      ? [{ name: test.name, failure: toFailure(test.nextStep), run: () => this.checkTest() }]
      : [];
    return [...loginCheck, ...this.listSetUpChecks(), ...testCheck];
  }

  /**
   * Lists the checks that the screen of the test email shows too: what else has to be right before the first incident.
   *
   * @returns the checks; none while nobody can sign up for emails.
   */
  listSetUpChecks(): readonly IDoctorCheck[] {
    const { limit, records } = words;
    return this.isForSubscribers()
      ? [
          {
            name: records.name,
            failure: toFailure(records.nextStep),
            run: () => this.checkRecords(),
          },
          { name: limit.name, failure: toFailure(limit.nextStep), run: () => this.checkLimit() },
        ]
      : [];
  }

  private isForSubscribers(): boolean {
    const { email, subscriberUrl } = this.sources.config;
    return email !== undefined && subscriberUrl !== undefined;
  }

  private async checkLogin(
    checkMailLogin: NonNullable<IDoctorMailSources['checkMailLogin']>,
  ): Promise<IDoctorFinding[]> {
    const { reason, verdict } = await checkMailLogin();
    const advice = words.login.refused(reason ?? '');
    return verdict === StatusMailVerdict.accepted
      ? []
      : [{ code: 'Status/MailPaused', severity: error, ...advice }];
  }

  /** Looks up SPF at the domain of the sender, and DMARC there and above. */
  private async checkRecords(): Promise<IDoctorFinding[]> {
    const { config, dnsLookup } = this.sources;
    const { manySpf, nextStep, noDmarc, noSpf, unknown } = words.records;
    const domain = toSenderAddress(config.email?.from ?? '').replace(/^.*@/, '');
    let answers: string[][];
    try {
      answers = await Promise.all([
        dnsLookup.readTextRecords(domain),
        ...listDomains(domain).map((one) => dnsLookup.readTextRecords(`_dmarc.${one}`)),
      ]);
    } catch {
      return [{ ...toFailure(nextStep), problem: unknown(domain) }];
    }
    const [texts = [], ...dmarc] = answers;
    const spfCount = texts.filter((text) => /^v=spf1(?: |$)/i.test(text)).length;
    const hasDmarc = dmarc.flat().some((text) => /^v=DMARC1\s*(?:;|$)/i.test(text));
    return [
      ...(spfCount === 0 ? [toSenderFinding(noSpf(domain))] : []),
      ...(spfCount > 1 ? [toSenderFinding(manySpf(domain))] : []),
      ...(hasDmarc ? [] : [toSenderFinding(noDmarc(domain))]),
    ];
  }

  /** Compares how many people one update goes to with what the provider takes in a day. */
  private async checkLimit(): Promise<IDoctorFinding[]> {
    const { limit } = words;
    const perDay = this.sources.config.email?.perDay;
    if (perDay === undefined) return [{ code: null, severity: note, ...limit.unknown }];
    const reader = await this.openReader();
    if (reader === null) return [this.toNotReadable()];
    const [row] = await reader.readAll<IPeopleCountRow>({
      sql: 'SELECT COUNT(*) AS peopleCount FROM subscriber WHERE channel = ?1 AND state = ?2',
      values: [SubscriberChannel.email, SubscriberState.active],
    });
    const peopleCount = row?.peopleCount ?? 0;
    return peopleCount > perDay
      ? [
          {
            ...{ code: 'Status/MailLimitLow', severity: warning },
            ...limit.low(peopleCount, perDay),
          },
        ]
      : [];
  }

  private async checkTest(): Promise<IDoctorFinding[]> {
    const { adminUrl = '', email } = this.sources.config;
    if (email === undefined) return [];
    const reader = await this.openReader();
    if (reader === null) return [this.toNotReadable()];
    return (await new SendSwitchService(reader, email).isOn())
      ? []
      : [toSenderFinding(words.test.notPassed(`${adminUrl.replace(/\/$/, '')}${testEmailPath}`))];
  }

  /** @returns the database; `null` when it cannot be used, which another check says. */
  private openReader(): Promise<IStatusReader | null> {
    return this.sources.openReader().catch(() => null);
  }

  private toNotReadable(): IDoctorFinding {
    const { notReadable } = doctorWords.database;
    return { code: 'Status/CheckNotMade', severity: note, ...notReadable };
  }
}

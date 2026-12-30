import { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import type { ISentTestMail } from '../interfaces/i-sent-test-mail.js';
import { toSenderAddress } from './mail-sender.function.js';

/** The headers of a message, by their names in lower case, each unfolded and in the order they came. */
type MailHeaders = ReadonlyMap<string, readonly string[]>;

/** What one signature of a message says. */
interface IDkimSignature {
  /** The domain that signed. */
  domain: string;
  /** The signature itself. */
  value: string;
  /** The headers it covers, in lower case. */
  signedNames: ReadonlySet<string>;
}

/** What tells for which signature a mailbox gave its result, as far as the mailbox says it. */
interface IDkimResult {
  /** Whether it is right. */
  isPass: boolean;
  /** The domain; empty for none. */
  domain: string;
  /** The first characters of the signature; empty for none. */
  valueStart: string;
}

/** The two headers of RFC 8058, which the signature has to cover. */
const leaveHeaderNames = ['list-unsubscribe', 'list-unsubscribe-post'] as const;

/** @returns a text without any white space: folding may have put some anywhere. */
function squeeze(text: string): string {
  return text.replace(/\s+/g, '');
}

/** Reads the headers wherever they stand in what was pasted: some mail programs write lines of their own above them. */
function readHeaders(pasted: string): MailHeaders {
  const headers = new Map<string, string[]>();
  let values: string[] | null = null;
  for (const line of pasted.split(/\r?\n/)) {
    const [, name, value = ''] = /^([A-Za-z][A-Za-z0-9-]*):(.*)$/.exec(line) ?? [];
    if (name !== undefined) {
      values = [...(headers.get(name.toLowerCase()) ?? []), value.trim()];
      headers.set(name.toLowerCase(), values);
    } else if (values !== null && /^[ \t]+\S/.test(line)) {
      values[values.length - 1] += ` ${line.trim()}`;
    } else {
      values = null;
    }
  }
  return headers;
}

/** Reads one `DKIM-Signature` (RFC 6376 §3.5). */
function readSignature(header: string): IDkimSignature {
  const tags = new Map(
    header.split(';').map((tag) => {
      const [name = '', ...value] = tag.split('=');
      return [name.trim(), squeeze(value.join('='))] as const;
    }),
  );
  return {
    domain: (tags.get('d') ?? '').toLowerCase(),
    value: tags.get('b') ?? '',
    signedNames: new Set((tags.get('h') ?? '').toLowerCase().split(':')),
  };
}

/** Reads what one `Authentication-Results` says of the signatures (RFC 8601). */
function readResults(header: string): IDkimResult[] {
  const parts = header.replace(/\([^()]*\)/g, ' ').split(';');
  return parts.flatMap((part) => {
    const verdict = /^\s*dkim\s*=\s*(\w+)/i.exec(part)?.[1];
    if (verdict === undefined) return [];
    const readProperty = (name: string): string =>
      new RegExp(String.raw`\sheader\.${name}\s*=\s*"?([^\s"]+)`, 'i').exec(part)?.[1] ?? '';
    // `header.i` can have a name before the domain, `header.d` never.
    const domain = [readProperty('d'), readProperty('i').replace(/^.*@/, '')].find(
      (one) => one !== '',
    );
    return [
      {
        isPass: verdict.toLowerCase() === 'pass',
        domain: (domain ?? '').toLowerCase(),
        valueStart: readProperty('b'),
      },
    ];
  });
}

/** @returns whether a result is about this signature. One that names nothing is about every signature. */
function isAbout({ domain, valueStart }: IDkimResult, signature: IDkimSignature): boolean {
  const isDomain =
    domain === '' || domain === signature.domain || domain.endsWith(`.${signature.domain}`);
  return isDomain && signature.value.startsWith(valueStart);
}

/**
 * Finds out from the headers of the test email, as it arrived, whether people can leave with one click (F50, design part 2
 * §10.2). Mail programs do what the two unsubscribe headers say only when a right DKIM signature covers both (RFC 8058 §4).
 *
 * @remarks
 * The mailbox has checked the signature. That cannot be done again here, because the body is not there. An owner who
 * changes the text before pasting it fools nobody but their own readers.
 */
export class MailHeaderCheckService {
  /**
   * Looks for everything that is wrong.
   *
   * @param pasted - what somebody copied from their mail program.
   * @param sent - the test email that was sent.
   * @returns what is wrong; nothing when mail may go out.
   */
  findFaults(pasted: string, sent: ISentTestMail): MailHeaderFault[] {
    const headers = readHeaders(pasted);
    const [from] = headers.get('from') ?? [];
    if (from === undefined) return [MailHeaderFault.notHeaders];
    if (toSenderAddress(from) !== sent.senderAddress || this.isEarlierTest(headers, sent)) {
      return [MailHeaderFault.otherEmail];
    }
    const faults = [this.findSignatureFault(headers)].filter((fault) => fault !== null);
    if (this.hasLeaveHeaders(headers, sent)) return faults;
    // A header that is gone cannot be signed, so that is not a second thing to put right.
    return [
      MailHeaderFault.leaveHeadersChanged,
      ...faults.filter((fault) => fault !== MailHeaderFault.leaveHeadersNotSigned),
    ];
  }

  /** @returns whether the link to leave is one of ours, of a test before this one. */
  private isEarlierTest(headers: MailHeaders, { leaveAddress }: ISentTestMail): boolean {
    const start = leaveAddress.slice(0, leaveAddress.lastIndexOf('/') + 1);
    const values = (headers.get('list-unsubscribe') ?? []).map(squeeze);
    return !values.includes(leaveAddress) && values.some((value) => value.startsWith(start));
  }

  /** @returns whether both headers are there once, as they were sent. */
  private hasLeaveHeaders(headers: MailHeaders, { leaveAddress }: ISentTestMail): boolean {
    const [addresses = [], posts = []] = leaveHeaderNames.map((name) =>
      (headers.get(name) ?? []).map(squeeze),
    );
    return (
      addresses.length === 1 &&
      addresses[0] === leaveAddress &&
      posts.length === 1 &&
      posts[0]?.toLowerCase() === 'list-unsubscribe=one-click'
    );
  }

  /** @returns what is wrong with the signatures; `null` when a right one covers both headers. */
  private findSignatureFault(headers: MailHeaders): MailHeaderFault | null {
    const signatures = (headers.get('dkim-signature') ?? []).map(readSignature);
    if (signatures.length === 0) return MailHeaderFault.notSigned;
    // Each server writes above what is there, so the first is the mailbox's own.
    const results = (headers.get('authentication-results') ?? [])
      .map(readResults)
      .find((found) => found.length > 0);
    if (results === undefined) return MailHeaderFault.noVerdict;
    const passes = results.filter(({ isPass }) => isPass);
    const valid = signatures.filter((one) => passes.some((result) => isAbout(result, one)));
    if (valid.length === 0) return MailHeaderFault.signatureInvalid;
    return valid.some(({ signedNames }) => leaveHeaderNames.every((name) => signedNames.has(name)))
      ? null
      : MailHeaderFault.leaveHeadersNotSigned;
  }
}

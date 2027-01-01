import {
  type ILoopbackSmtpRelay,
  startLoopbackSmtpRelay,
} from '../../packages/monitor-runners/src/services/loopback-smtp-relay.spec-support.js';

/** An email as it arrived. */
export interface IArrivedMail {
  /** Whose mailbox it is in. */
  readonly to: string;
  readonly subject: string;
  /** All headers, as a mailbox shows them. */
  readonly headerText: string;
  /** The headers by their names in lower case, each on one line. */
  readonly headers: ReadonlyMap<string, string>;
  /** The part for programs that show no HTML. */
  readonly text: string;
  /** The part for the others. */
  readonly html: string;
}

/** Reads the headers of a message or of a part of it. */
function readHeaders(headerText: string): Map<string, string> {
  const lines = headerText.replace(/\r\n[ \t]+/gu, ' ').split('\r\n');
  return new Map(
    lines.map((line) => {
      const end = line.indexOf(':');
      return [line.slice(0, end).toLowerCase(), line.slice(end + 1).trim()];
    }),
  );
}

/** Splits a message, or a part of it, into its headers and its body. */
function splitPart(part: string): [headerText: string, body: string] {
  const end = part.indexOf('\r\n\r\n');
  return [part.slice(0, end), part.slice(end + 4)];
}

/** Undoes how a body travelled. */
function decodeBody(body: string, encoding: string): string {
  if (encoding === 'base64') return Buffer.from(body, 'base64').toString('utf8');
  if (encoding !== 'quoted-printable') return body;
  const bytes = body
    .replace(/=\r\n/gu, '')
    .replace(/=([\dA-F]{2})/gu, (_, code: string) =>
      String.fromCharCode(Number.parseInt(code, 16)),
    );
  return Buffer.from(bytes, 'latin1').toString('utf8');
}

/** Reads a message as a mail program does. */
function readMessage(message: string): IArrivedMail {
  const [headerText, body] = splitPart(message);
  const headers = readHeaders(headerText);
  const boundary = /boundary="([^"]+)"/u.exec(headers.get('content-type') ?? '')?.[1] ?? '';
  const parts = new Map(
    body
      .split(`--${boundary}`)
      .slice(1, -1)
      .map((part) => {
        const [partHeaderText, partBody] = splitPart(part.replace(/^\r\n/u, ''));
        const partHeaders = readHeaders(partHeaderText);
        const encoding = partHeaders.get('content-transfer-encoding') ?? '';
        const [type = ''] = (partHeaders.get('content-type') ?? '').split(';');
        return [type, decodeBody(partBody, encoding).replaceAll('\r\n', '\n')];
      }),
  );
  return {
    ...{ to: headers.get('to') ?? '', subject: headers.get('subject') ?? '', headerText, headers },
    ...{ text: parts.get('text/plain') ?? '', html: parts.get('text/html') ?? '' },
  };
}

/**
 * A mail provider with the mailboxes of everybody, on this machine (F50, task 1799): it speaks SMTP over TLS, and a test can have
 * it refuse.
 */
export class MailProvider {
  private constructor(
    private readonly relay: ILoopbackSmtpRelay,
    private readonly replies: Record<string, string>,
  ) {}

  /** Opens it on a free port. */
  static async open(): Promise<MailProvider> {
    const replies: Record<string, string> = {};
    return new MailProvider(await startLoopbackSmtpRelay(replies), replies);
  }

  /** `SMTP_URL` of whoever sends through it. */
  get url(): string {
    return `smtp://MarkedPrivateUser:MarkedPrivatePassword@127.0.0.1:${String(this.relay.port)}`;
  }

  /** How many messages it has taken. */
  get takenCount(): number {
    return this.relay.messages.length;
  }

  /** Refuses every message from now on, at its first command. */
  refuse(reply: string): void {
    this.replies.MAIL = reply;
  }

  /** Takes messages again. */
  takeAgain(): void {
    delete this.replies.MAIL;
  }

  /** @returns what arrived, in its order, from the message with this number on. */
  readMails(from = 0): IArrivedMail[] {
    return this.relay.messages.slice(from).map(readMessage);
  }

  /** Stops it. */
  close(): Promise<void> {
    return this.relay.close();
  }
}

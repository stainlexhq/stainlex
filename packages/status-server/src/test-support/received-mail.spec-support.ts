/** The header by which one leaves, as the test email of the specs carries it. */
export const testLeaveAddress = '<https://status-mail.larkmoor.example/leave/testtoken>';

/** What is different about a message that arrived. */
export interface IReceivedMailParts {
  /** The header `From`. */
  from?: string;
  /** The value of `List-Unsubscribe`, when the lines are the usual ones. */
  leaveAddress?: string;
  /** The two headers by which one leaves, as lines. */
  leaveLines?: readonly string[];
  /** The `h=` list of the signature; `null` for a message without one. */
  signedNames?: string | null;
  /** What each server on the way says of the signature, the mailbox first. */
  results?: readonly string[];
  /** Other header lines. */
  more?: readonly string[];
}

/** @returns the line of a signature over some headers; none for a message without one. */
function toSignature(signedNames: string | null): string[] {
  return signedNames === null
    ? []
    : [
        `DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=larkmoor.example;\r\n s=s1; h=${signedNames}; bh=47DEQ=;\r\n b=AbCd\r\n Ef1234567890==`,
      ];
}

/**
 * Writes the headers of a message as a mailbox shows them.
 *
 * @param parts - what is different from a test email that is as it should be.
 * @returns the lines, with the line breaks of a message.
 */
export function buildReceivedHeaders(parts: IReceivedMailParts = {}): string {
  const {
    from = 'Larkmoor status <Status@larkmoor.example>',
    leaveAddress = testLeaveAddress,
    leaveLines = [
      `List-Unsubscribe: ${leaveAddress}`,
      'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    ],
    signedNames = 'from:to:subject:list-unsubscribe:list-unsubscribe-post',
    results = [
      'mx.example.com; dkim=pass header.i=@larkmoor.example header.s=s1 header.b=AbCdEf12',
    ],
    more = [],
  } = parts;
  return [
    'Delivered-To: ada@example.com',
    'Received: by mx.example.com; Wed, 30 Dec 2026 06:02:11 -0800 (PST)',
    ...results.map((result) => `Authentication-Results: ${result}`),
    ...toSignature(signedNames),
    ...more,
    `From: ${from}`,
    'To: ada@example.com',
    'Subject: Test',
    ...leaveLines,
    'MIME-Version: 1.0',
  ].join('\r\n');
}

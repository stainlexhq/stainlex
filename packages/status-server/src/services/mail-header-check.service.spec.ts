import { describe, expect, it } from 'vitest';

import { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import {
  buildReceivedHeaders,
  testLeaveAddress,
} from '../test-support/received-mail.spec-support.js';
import { MailHeaderCheckService } from './mail-header-check.service.js';

const sent = { senderAddress: 'status@larkmoor.example', leaveAddress: testLeaveAddress };

/** Checks what somebody pasted against the email that was sent. */
function check(pasted: string): MailHeaderFault[] {
  return new MailHeaderCheckService().findFaults(pasted, sent);
}

describe('MailHeaderCheckService (F50, task 1793)', () => {
  it('reads the h= list of a folded header', () => {
    const folded = buildReceivedHeaders({
      signedNames: 'from:to:subject\r\n\t:date:List-Unsubscribe\r\n        :list-unsubscribe-post',
    });
    expect(folded).toContain('\r\n\t:date');
    expect(check(folded)).toEqual([]);
    expect(check(folded.replaceAll('\r\n', '\n'))).toEqual([]);

    for (const signedNames of ['from:to:list-unsubscribe', 'from\r\n :to:list-unsubscribe-post']) {
      expect(check(buildReceivedHeaders({ signedNames })), signedNames).toEqual([
        MailHeaderFault.leaveHeadersNotSigned,
      ]);
    }
  });

  it('takes the whole message, with what a mail program writes above it', () => {
    const above = 'Original Message\nMessage ID\t<a@b>\nSPF:\tPASS with IP 192.0.2.1\n\n';
    const below = '\r\n\r\n<p>From: somebody@example.com</p>\r\nTo: nobody@example.com';
    expect(check(`${above}${buildReceivedHeaders()}${below}`)).toEqual([]);
  });

  it('counts only a signature that has passed', () => {
    const failed = 'mx.example.com; dkim=fail header.i=@larkmoor.example header.b=AbCdEf12';
    expect(check(buildReceivedHeaders({ results: [failed] }))).toEqual([
      MailHeaderFault.signatureInvalid,
    ]);
    // What passed is the signature of the provider, which leaves the two headers out.
    const providerOnly = `${failed}; dkim=pass header.i=@provider.example header.b=Zz9/8765`;
    const secondSignature =
      'DKIM-Signature: v=1; d=provider.example; s=p1; h=from:to; b=Zz9/8765432';
    expect(
      check(buildReceivedHeaders({ results: [providerOnly], more: [secondSignature] })),
    ).toEqual([MailHeaderFault.leaveHeadersNotSigned]);
  });

  it('does not guess which of two signatures of one domain has passed', () => {
    const covering = 'from:to:list-unsubscribe:list-unsubscribe-post';
    const second = (names: string): string =>
      `DKIM-Signature: v=1; d=larkmoor.example; s=s2; h=${names}; b=Zz9/8765432`;
    const mixed =
      'mx.example.com; dkim=fail header.d=larkmoor.example; dkim=pass header.d=larkmoor.example';
    const { leaveHeadersNotSigned, noVerdict } = MailHeaderFault;
    expect(check(buildReceivedHeaders({ results: [mixed], more: [second('from:to')] }))).toEqual([
      noVerdict,
    ]);
    const nameless = 'mx.example.com; dkim=pass';
    expect(check(buildReceivedHeaders({ results: [nameless], more: [second('from:to')] }))).toEqual(
      [noVerdict],
    );
    // It does not matter which one when both cover the two headers, or neither, or all have passed.
    expect(check(buildReceivedHeaders({ results: [mixed], more: [second(covering)] }))).toEqual([]);
    expect(
      check(
        buildReceivedHeaders({ signedNames: 'from', results: [mixed], more: [second('from:to')] }),
      ),
    ).toEqual([leaveHeadersNotSigned]);
    const both = mixed.replace('dkim=fail', 'dkim=pass');
    expect(check(buildReceivedHeaders({ results: [both], more: [second('from:to')] }))).toEqual([]);
  });

  it('believes the mailbox, and not a server on the way to it', () => {
    const results = [
      'mx.example.com; dkim=fail (bad signature; altered) header.d=larkmoor.example',
      'relay.example.net; dkim=pass header.d=larkmoor.example',
    ];
    expect(check(buildReceivedHeaders({ results }))).toEqual([MailHeaderFault.signatureInvalid]);
  });

  it('reads what Outlook writes, without the name of the server', () => {
    const outlook =
      'spf=pass (sender IP is 192.0.2.1)\r\n smtp.mailfrom=larkmoor.example; dkim=pass (signature was verified)\r\n header.d=larkmoor.example;dmarc=pass action=none header.from=larkmoor.example;';
    expect(check(buildReceivedHeaders({ results: [outlook] }))).toEqual([]);
  });

  it('tells a missing signature from a mailbox that says nothing', () => {
    expect(check(buildReceivedHeaders({ results: [] }))).toEqual([MailHeaderFault.noVerdict]);
    expect(check(buildReceivedHeaders({ signedNames: null }))).toEqual([MailHeaderFault.notSigned]);
  });

  it('finds unsubscribe headers that the provider removed, replaced or doubled', () => {
    const replaced = 'List-Unsubscribe: <https://provider.example/u/1>';
    for (const leaveLines of [
      [],
      [replaced, 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'],
      [`List-Unsubscribe: ${testLeaveAddress}`],
      [
        `List-Unsubscribe: ${testLeaveAddress}`,
        ...[replaced, 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'],
      ],
    ]) {
      expect(check(buildReceivedHeaders({ leaveLines })), leaveLines.join()).toEqual([
        MailHeaderFault.leaveHeadersChanged,
      ]);
    }
  });

  it('names everything to put right at once, but no fault that follows from another', () => {
    const { leaveHeadersChanged, notSigned } = MailHeaderFault;
    const leaveLines: string[] = [];
    expect(check(buildReceivedHeaders({ leaveLines, signedNames: null }))).toEqual([
      ...[leaveHeadersChanged, notSigned],
    ]);
    expect(check(buildReceivedHeaders({ leaveLines, signedNames: 'from:to' }))).toEqual([
      leaveHeadersChanged,
    ]);
  });

  it('knows another email, an earlier test and what is no email at all', () => {
    const { otherEmail, notHeaders } = MailHeaderFault;
    expect(check(buildReceivedHeaders({ from: 'Shop <news@shop.example>' }))).toEqual([otherEmail]);
    const earlier = buildReceivedHeaders().replace('testtoken', 'earliertoken');
    expect(check(earlier)).toEqual([otherEmail]);
    for (const text of ['', 'Hello there', 'Larkmoor status\nto me']) {
      expect(check(text)).toEqual([notHeaders]);
    }
  });
});

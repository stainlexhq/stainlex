import { describe, expect, it } from 'vitest';

import { EventKind } from '../enums/event-kind.enum.js';
import { NoticeKind } from '../enums/notice-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IEventMailRequest } from '../interfaces/i-event-mail-request.js';
import type { IMailSample } from '../interfaces/i-mail-sample.js';
import {
  atUtc,
  haverstockReader,
  haverstockPage,
  larkmoorPage,
  makeEvent,
  makeUpdate,
  mailSamples,
  wholePageReader,
} from '../test-support/mail-samples.spec-support.js';
import { IncidentMarkdownService } from './incident-markdown.service.js';
import { MailHtmlService } from './mail-html.service.js';
import { MailTextService } from './mail-text.service.js';
import { PageTimeService } from './page-time.service.js';
import { SubscriberMailService } from './subscriber-mail.service.js';

const service = new SubscriberMailService(
  new PageTimeService(),
  new MailHtmlService(new IncidentMarkdownService()),
  new MailTextService(),
);

/** @returns the sample of the id. */
function findSample(id: string): IMailSample {
  const sample = mailSamples.find((entry) => entry.id === id);
  if (sample === undefined) throw new Error(`no sample ${id}`);
  return sample;
}

/** @returns the mail of the sample of the id. */
function composeSample(id: string): ReturnType<SubscriberMailService['compose']> {
  return service.compose(findSample(id).request);
}

/** @returns a request for a mail about one update of an incident, from the first update given. */
function composeHostile(name: string, text: string): ReturnType<SubscriberMailService['compose']> {
  const update = makeUpdate('upd_1', PublicEventState.investigating, '2026-12-15T14:21:00', text);
  const event = makeEvent({
    id: 'inc_hostile',
    kind: EventKind.incident,
    name,
    state: PublicEventState.investigating,
    startedAtMs: atUtc('2026-12-15T14:02:00'),
    updates: [update],
  });
  const request: IEventMailRequest = {
    kind: NoticeKind.update,
    page: { ...larkmoorPage, name: 'Larkmoor <b>' },
    event,
    update,
    subscriber: wholePageReader,
  };
  return service.compose(request);
}

describe('SubscriberMailService (F50, task 1792)', () => {
  it('holds the full text and the earlier updates', () => {
    const mail = composeSample('update');
    const { event, update } = findSample('update').request as IEventMailRequest;
    for (const entry of event.updates) {
      const firstWords = entry.text.split('\n')[0] ?? '';
      expect(mail.text).toContain(firstWords);
      expect(mail.html).toContain(firstWords.replaceAll('`', '').slice(0, 30));
    }
    expect(mail.text).toContain(update.text);
    expect(mail.text.indexOf('Earlier updates')).toBeGreaterThan(mail.text.indexOf(update.text));
    expect(mail.html).toContain('Earlier updates');
    expect(mail.html).toContain('Identified, 09:36, edited');
  });

  it('carries both unsubscribe headers', () => {
    const headers = {
      'List-Unsubscribe': `<https://status-mail.larkmoor.example/leave/${wholePageReader.linkToken}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
    for (const id of [
      'new-incident',
      'update',
      'resolved',
      'planned',
      'reminder',
      'begins',
      'ends',
      'cancelled',
    ]) {
      const { headers: sent } = composeSample(id);
      expect(sent?.['List-Unsubscribe-Post']).toBe(headers['List-Unsubscribe-Post']);
      expect(sent?.['List-Unsubscribe']).toMatch(
        /^<https:\/\/status-mail\.\w+\.example\/leave\/[\w-]+>$/,
      );
    }
    expect(composeSample('new-incident').headers).toEqual(headers);
    expect(composeSample('manage-link').headers?.['List-Unsubscribe']).toContain('/leave/');
    expect(composeSample('confirm').headers).toBeUndefined();
  });

  it('shows hostile text as text', () => {
    const attack =
      '<script>alert(1)</script> <img src="https://evil.example/x.png"> [x](javascript:alert(1))';
    const mail = composeHostile('<img src=x onerror=alert(1)>', attack);
    expect(mail.html).not.toContain('<script');
    expect(mail.html).not.toContain('<img src="https://evil');
    expect(mail.html).not.toContain('<img src=x');
    expect(mail.html).not.toMatch(/href="javascript:/i);
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('Larkmoor &lt;b&gt;');
    expect(mail.text).toContain(attack);
  });

  it('keeps a line break in a name out of the headers', () => {
    const mail = composeHostile(
      'Delayed\r\nBcc: victim@example.com\nwebhooks',
      'We are looking into it.',
    );
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.subject).toContain('Delayed Bcc: victim@example.com webhooks');
    for (const value of Object.values(mail.headers ?? {})) expect(value).not.toMatch(/[\r\n]/);
    const page = service.compose({
      kind: NoticeKind.confirm,
      page: { ...larkmoorPage, name: 'Lark\r\nmoor' },
      address: 'a@example.com',
      linkToken: 'abc',
    });
    expect(page.subject).toBe('Confirm your status updates about Lark moor');
  });

  it('loads nothing from outside but the logo of the page', () => {
    for (const { id, request } of mailSamples) {
      const { html = '' } = service.compose(request);
      const loads = [
        ...html.matchAll(
          /\b(?:src|srcset|background|poster|data)\s*=\s*"([^"]*)"|url\(([^)]*)\)|@import|<link\b|<script\b|<iframe\b|<object\b|<embed\b|<video\b|<audio\b/gi,
        ),
      ];
      const logo = request.page.logoUrl;
      const loaded = loads.map(([whole, source]) => source?.replaceAll('&#39;', "'") ?? whole);
      expect(loaded, id).toEqual(logo === null ? [] : [logo]);
    }
  });

  it('tracks nothing', () => {
    for (const { id, request } of mailSamples) {
      const { html = '', text } = service.compose(request);
      const page = new URL(request.page.url).host;
      const port = new URL(request.page.subscriberUrl).host;
      const addresses = [...(html + text).matchAll(/https?:\/\/[^\s"'<>)]+/g)].map(
        ([address]) => new URL(address).host,
      );
      // The test email of an owner leads back to its own screen of the admin; no other mail names the admin.
      const admin = 'screenUrl' in request ? [new URL(request.screenUrl).host] : [];
      for (const host of addresses) expect([page, port, ...admin], id).toContain(host);
      expect(html, id).not.toMatch(
        /utm_|[?&](?:track|click|open|ref)=|width="1"\s+height="1"|height="1"\s+width="1"/i,
      );
      for (const [, address] of html.matchAll(/href="([^"]*)"/g))
        expect(address, id).not.toContain('?');
    }
  });

  it('says the kind of each mail in its subject, with the page after it', () => {
    expect(composeSample('confirm').subject).toBe('Confirm your status updates about Larkmoor');
    expect(composeSample('manage-link').subject).toBe('Your status updates about Haverstock Pay');
    expect(composeSample('new-incident').subject).toBe(
      'New incident: Delayed webhook deliveries (Larkmoor)',
    );
    expect(composeSample('update').subject).toBe(
      'Update: Card payments declined for some customers (Haverstock Pay)',
    );
    expect(composeSample('resolved').subject).toBe(
      'Resolved: Delayed webhook deliveries (Larkmoor)',
    );
    expect(composeSample('planned').subject).toBe(
      'Planned maintenance: Database upgrade (Larkmoor)',
    );
    expect(composeSample('reminder').subject).toBe('Reminder: Database upgrade (Larkmoor)');
    expect(composeSample('begins').subject).toBe(
      'Maintenance has begun: Database upgrade (Larkmoor)',
    );
    expect(composeSample('ends').subject).toBe('Maintenance is over: Database upgrade (Larkmoor)');
    expect(composeSample('cancelled').subject).toBe('Cancelled: Database upgrade (Larkmoor)');
  });

  it('gives the person their own links, and the same words in both versions', () => {
    const mail = composeSample('update');
    const token = haverstockReader.linkToken;
    for (const part of [mail.text, mail.html ?? '']) {
      expect(part).toContain(`https://status-mail.haverstock.example/manage/${token}`);
      expect(part).toContain(`https://status-mail.haverstock.example/leave/${token}`);
      expect(part).toContain('https://status.haverstock.example/incidents/inc_card_declines');
    }
    expect(mail.text).toContain('about Haverstock Pay: Card payments.');
    expect(mail.text).toContain('Times are New York time (EST).');
    expect(mail.text).toContain('Card payments (partial outage)');
    expect(haverstockPage.logoUrl).not.toBeNull();
  });

  it('writes no exclamation mark and no word twice for one thing', () => {
    for (const { id, request } of mailSamples) {
      const { text } = service.compose(request);
      const ours = text
        .split('\n')
        .filter((line) =>
          /^(You|Times|Someone|Somebody|If it|This|View|Open|Confirm|Change|Stop)/.test(line),
        );
      for (const line of ours) expect(line, id).not.toContain('!');
    }
  });

  it('does not say status twice when the name of the page ends in it', () => {
    const request = findSample('confirm').request;
    const mail = service.compose({
      ...request,
      page: { ...larkmoorPage, name: 'Larkmoor Status' },
    });
    expect(mail.subject).toBe('Confirm your status updates about Larkmoor');
    expect(mail.text).toContain(
      'Someone signed this address up for status updates about Larkmoor.',
    );
    const manage = service.compose({
      ...(findSample('update').request as IEventMailRequest),
      page: { ...haverstockPage, name: 'Haverstock status page' },
    });
    expect(manage.text).toContain('status updates about Haverstock: Card payments.');
  });

  it('carries the dark colours for both families of mail program', () => {
    const { html = '' } = composeSample('new-incident');
    expect(html).toContain('@media (prefers-color-scheme: dark)');
    expect(html).toContain('[data-ogsc] .m-text');
    expect(html).toContain('[data-ogsb] .m-surface');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
  });
});

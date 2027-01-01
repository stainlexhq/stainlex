import { describe, expect, it } from 'vitest';

import { judgeSignUp } from '../browser/sign-up-outcome.js';
import { pageStyle } from '../constants/page-style.constant.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createStatusPageServices } from '../status-page.module.js';
import {
  createGoodDayModel,
  exampleAssets,
} from '../test-support/front-page-models.spec-support.js';
import { hubModels } from '../test-support/hub-models.spec-support.js';
import { createComponent } from '../test-support/site-model-parts.spec-support.js';

const { assets, frontPage, historyPage } = createStatusPageServices();
const subscriberUrl = 'https://status-mail.example.net';

/** @returns the front page of a good day, with sign-up unless a test takes it away. */
function draw(change: Partial<ISiteModel> = {}, page = { subscriberUrl }): string {
  const model = createGoodDayModel();
  const changed = { ...model, ...change, page: { ...model.page, ...page } };
  return frontPage.renderFrontPage(changed, exampleAssets).toString();
}

/** @returns the policy a page sets itself. */
function readPolicy(page: string): string {
  const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(page)?.[1] ?? '';
  return policy.replaceAll('&#39;', "'");
}

describe('SignUpFormService (F50, task 1786)', () => {
  it('offers the feeds when the port is down', () => {
    const page = draw();
    const failure = judgeSignUp(null, null);
    expect(failure).toBe('unreachable');
    expect([502, 503, 504, 200, 204, 400, 429].map((status) => judgeSignUp(status, null))).toEqual([
      ...['unreachable', 'unreachable', 'unreachable', null, null, 'refused', 'tooMany'],
    ]);

    // With a script: one message for each failure, hidden until then, that names what works.
    const message = new RegExp(
      `<p class="subscribe-failed[^>]*data-status-sign-up-failure="${String(failure)}" hidden>(.*?)</p>`,
    ).exec(page)?.[1];
    expect(message).toContain('Sign-up for status updates does not work right now.');
    expect(message).toContain('The RSS and Atom feeds work meanwhile.');
    // Without one: said before the browser leaves the page.
    expect(page).toMatch(
      /subscribe-without-script[^>]*>If the next page does not open.*feeds do\./,
    );
    // And the feeds are on the page itself, which needs no server.
    const panel = page.slice(page.indexOf('id="get-updates"'));
    expect(panel).toMatch(/href="[^"]*\/history\.rss"[^]*href="[^"]*\/history\.atom"/);
  });

  it('says that sign-up is open again tomorrow while it is paused for the day', () => {
    const waits = [null, '', 'soon', '60', '3600', '3601', '86400'];
    expect(waits.map((wait) => judgeSignUp(429, wait))).toEqual([
      ...['tooMany', 'tooMany', 'tooMany', 'tooMany', 'tooMany', 'tooManyToday', 'tooManyToday'],
    ]);

    const readMessage = (outcome: string): string =>
      new RegExp(`data-status-sign-up-failure="${outcome}" hidden>(.*?)</p>`).exec(draw())?.[1] ??
      '';
    expect(readMessage('tooManyToday')).toContain(
      '<b>No more sign-ups today.</b> Sign-up is open again tomorrow. The RSS and Atom feeds work meanwhile.',
    );
    expect(readMessage('tooManyToday')).not.toContain('in an hour');
    expect(readMessage('tooMany')).toContain('Try again in an hour.');
  });

  it('is on the page only while there is an address for it', () => {
    const model = createGoodDayModel();
    const without = frontPage.renderFrontPage(model, exampleAssets).toString();
    expect(without).not.toContain('<form');
    expect(readPolicy(without)).toContain(
      "connect-src 'self'; base-uri 'none'; form-action 'none'",
    );

    const page = draw();
    expect(page).toContain(`method="post" action="${subscriberUrl}/subscribe"`);
    expect(readPolicy(page)).toContain(
      `connect-src 'self' ${subscriberUrl}; base-uri 'none'; form-action 'self' ${subscriberUrl}`,
    );
  });

  it('has a field that people neither see nor reach, and that says to leave it empty', () => {
    const [field = ''] = /<div class="subscribe-topic".*?<\/div>/s.exec(draw()) ?? [];
    expect(field).toMatch(/name="topic"[^>]*tabindex="-1"[^>]*autocomplete="off"/);
    expect(field).toContain('Leave this empty');
    expect(pageStyle).toContain('.subscribe-topic { display: none; }');
  });

  it('opens the policy of no other page', () => {
    const model = createGoodDayModel();
    const signUp = { ...model, page: { ...model.page, subscriberUrl } };
    expect(historyPage.renderHistoryPage(signUp, exampleAssets).toString()).toBe(
      historyPage.renderHistoryPage(model, exampleAssets).toString(),
    );
  });

  it('has no form that sends in a preview', () => {
    const model = createGoodDayModel();
    const page = { ...model.page, subscriberUrl };
    const preview = frontPage.renderFrontPage({ ...model, page }, assets.createInlineAssets(page));
    expect(preview.toString()).toContain('data-status-sign-up ');
    expect(readPolicy(preview.toString())).toContain("form-action 'none'");
  });

  it('tells components of one name apart by their groups', () => {
    const group = { description: null, position: 0, createdAtMs: 0, updatedAtMs: 0 };
    const page = draw({
      groups: [
        { ...group, id: 'eu', name: 'Europe' },
        { ...group, id: 'us', name: 'America' },
      ],
      components: [
        createComponent('api-eu', 'API', { groupId: 'eu' }),
        createComponent('api-us', 'API', { groupId: 'us' }),
        createComponent('docs', 'Docs', { groupId: 'us' }),
      ],
    });
    const labels = [...page.matchAll(/name="part" value="([^"]*)">([^<]*)/g)];
    expect(labels.map(([, id, label]) => [id, label])).toEqual([
      ['api-eu', 'API (Europe)'],
      ['api-us', 'API (America)'],
      ['docs', 'Docs'],
    ]);
  });

  it('says that a sign-up brings news of this page only', () => {
    const hub = hubModels['hub-ok']();
    const page = frontPage
      .renderFrontPage({ ...hub, page: { ...hub.page, subscriberUrl } }, exampleAssets)
      .toString();

    expect(page).toContain(
      'You get what we announce on this page. For news of one product, open its page and sign up there. Every email has a link to leave.',
    );
    expect(page).not.toContain('We write about incidents');
    // There is nothing to choose, and the server still has to hear that it is the whole page.
    expect(page).not.toContain('<fieldset>');
    expect(page).toContain('<input type="hidden" name="what" value="all">');

    const { linkedPages } = hubModels['page-suppliers']();
    expect(draw({ linkedPages })).toContain('We write about incidents');
    expect(draw({ linkedPages })).toContain('<fieldset>');
  });
});

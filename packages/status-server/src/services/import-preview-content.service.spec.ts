import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { createPeople, ImportWorld } from '../test-support/import-world.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';
import { AdminFormService } from './admin-form.service.js';
import { ImportPreviewContentService } from './import-preview-content.service.js';

const owner: ISignedInMember = {
  ...{ id: 'ann', name: 'Ann', role: MemberRole.owner, formToken: 'token' },
  hasRecentSignIn: true,
};

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** Reads an account and draws its report. */
async function draw(
  account: IStandInAccount,
  choice: OldSubscriberChoice | null = null,
): Promise<string> {
  await world.close();
  world = await ImportWorld.open(account);
  const { importId } = await world.read();
  const report = await world.previews.createReport(importId);
  if (report === null) throw new Error('There is no report.');
  const contents = new ImportPreviewContentService(new AdminFormService());
  return contents.renderContent(report, owner, choice).toString();
}

describe('ImportPreviewContentService (F50, task 1802)', () => {
  it('shows what comes over, what waits and what stays, and nothing this account has none of', async () => {
    const html = await draw(readRecordedAccount());
    const text = readWords(html);

    const headings = [...html.matchAll(/<h2 class="panel-title">([^<]+)</g)].map(([, one]) => one);
    expect(headings).toEqual([
      ...['What comes over', 'What waits for a later release', 'What stays at Statuspage'],
      ...['What no import can bring', 'Import'],
    ]);
    expect(text).toContain('7 components');
    expect(text).toContain('Batch exports');
    expect(text).toContain('A later release');
    expect(text).not.toMatch(/\bR[2-5]\b/);
    expect(text).not.toMatch(/\b0 /);
    expect(text).not.toContain('Posts to X');
  });

  it('asks only when there is something to ask, and chooses nothing by itself', async () => {
    expect(await draw(readRecordedAccount())).not.toContain('type="radio"');

    const active = createPeople(3, { created_at: '2023-05-01T10:00:00Z' });
    const asked = await draw({ ...readRecordedAccount(), active });
    expect(asked.match(/type="radio" name="oldSubscribers"/g)).toHaveLength(2);
    expect(asked).not.toContain(' checked');
    const answered = await draw({ ...readRecordedAccount(), active }, OldSubscriberChoice.ask);
    expect(answered).toContain('value="ask" checked');
  });

  it('has no button for a page that only some people may read', async () => {
    const account = readRecordedAccount();
    const html = await draw({
      ...account,
      page: { ...account.page, viewers_must_be_team_members: true },
    });

    expect(html).not.toContain('<form');
    expect(html).toMatch(/^<div class="message message-bad" role="alert"/);
  });

  it('draws the names from Statuspage as text', async () => {
    const account = readRecordedAccount();
    const components = account.components.map((one) => ({
      ...{ ...one, only_show_if_degraded: true },
      name: '<script>alert(1)</script>',
    }));

    const html = await draw({ ...account, components });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(readWords(html)).toContain('and 2 more');
  });
});

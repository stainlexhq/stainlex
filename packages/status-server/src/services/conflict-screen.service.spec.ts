import { EmergencyAction, type EmergencyFile, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { planDowntime } from '../test-support/downtime-screens.spec-support.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

const head = {
  ...{ schemaVersion: 1, at: '2026-12-29T14:02:00.000Z', generator: '9.9.9', pageId: 'page' },
};

/** Puts a change that did not fit into the database, as the intake does. */
async function addConflict(
  id: string,
  file: EmergencyFile | string,
  reason: string,
): Promise<void> {
  await screens.access.server.store.outsideWrites.write([
    {
      sql: `INSERT INTO emergencyEntry (id, state, reason, documentJson, seenAt) VALUES (?1, 'conflict', ?2, ?3, ?4)`,
      values: [id, reason, JSON.stringify(file), Date.parse('2026-12-29T14:10:00Z')],
    },
  ]);
}

/** Opens a screen and gives what a person reads there, without the menu. */
async function read(path: string, role: string = MemberRole.editor): Promise<string> {
  const html = await screens.open(path, role);
  return readWords(html.slice(html.indexOf('<main')));
}

describe('ConflictScreenService (F50, task 1742)', () => {
  it('shows a conflict until a person adds or discards it', async () => {
    const address = await planDowntime(screens);
    const incidentId = address.split('/').at(-1) ?? '';
    const finish: EmergencyFile = {
      ...{ ...head, id: 'finish000001', incidentId },
      ...{ action: EmergencyAction.finishDowntime, fields: { message: 'All <b>done</b>.' } },
    };
    await addConflict('finish000001', finish, 'it is over.');
    await addConflict('broken000001', '<html>Bad gateway</html>', 'it cannot be read.');

    const home = await read('/');
    expect(home).toContain(
      'The end of Database upgrade It was not added as it is, because it is over.',
    );
    expect(home).toContain('A file that cannot be read');
    expect(home).toContain('Conflict');
    expect(home).not.toContain('Nothing is wrong');

    const html = await screens.open('/log');
    const words = readWords(html);
    expect(words).toContain('The end of Database upgrade Conflict');
    expect(words).toContain('Written without the admin, 14:02.');
    expect(words).toContain('Text All &lt;b&gt;done&lt;/b&gt;.');
    expect(words).toContain('&lt;html&gt;Bad gateway&lt;/html&gt;');
    expect(html).toContain(`href="${address}"`);

    const answer = await screens.submit(html, 'value="broken000001"', { decision: 'discard' });
    expect(answer.headers.get('Location')).toBe('/log?done=settled');
    const left = await read('/log?done=settled');
    expect(left).toContain('Settled.');
    expect(left).not.toContain('A file that cannot be read');
    expect(left).toContain(
      'The editor discarded a change to the page that was made without the admin',
    );

    await screens.submit(await screens.open('/log'), 'value="finish000001"', {
      decision: 'addedByHand',
    });
    expect(await read('/log')).toContain(
      'The editor did by hand a change to Database upgrade that was made without the admin',
    );
    expect(await read('/')).toContain('Nothing is wrong');
  });

  it('says all that is needed to do it by hand, and names nothing by its id', async () => {
    const [component] = await screens.content.components.list('page');
    const file: EmergencyFile = {
      ...{ ...head, id: 'opened000001', incidentId: 'taken0000001' },
      action: EmergencyAction.openIncident,
      fields: {
        ...{ name: 'Cards fail', state: IncidentState.investigating, message: 'We are looking.' },
        components: [{ id: component?.id ?? '', status: 'major_outage' as never }],
      },
    };
    await addConflict(
      'opened000001',
      file,
      'the id already belongs to another incident or update.',
    );
    const words = await read('/log');
    expect(words).toContain('The new incident Cards fail');
    expect(words).toContain('Title Cards fail');
    expect(words).toContain('Text We are looking.');
    expect(words).toContain('Components Payments API: Major outage');
    expect(words).toContain('Readers do not see it.');
  });

  it('lets a viewer look and not decide', async () => {
    await addConflict('broken000001', 'nonsense', 'it cannot be read.');
    const html = await screens.open('/log', MemberRole.viewer);
    expect(readWords(html)).toContain('A file that cannot be read');
    expect(html).not.toContain('name="decision"');
    expect(await read('/', MemberRole.viewer)).toContain('Waiting for an editor');
  });
});

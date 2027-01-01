import { type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';
import { afterEach, describe, expect, it } from 'vitest';

import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import { MailTestWorld } from '../test-support/mail-test-world.spec-support.js';
import { DoctorMailService } from './doctor-mail.service.js';
import { DoctorService } from './doctor.service.js';
import { SendSwitchService } from './send-switch.service.js';

const worlds: MailTestWorld[] = [];

/** Opens a page whose test email has passed, so that only the rest can be wrong. */
async function openWorld(
  ...options: Parameters<typeof MailTestWorld.open>
): Promise<MailTestWorld> {
  const world = await MailTestWorld.open(...options);
  worlds.push(world);
  const { config } = world.sources;
  if (config.email === undefined) throw new Error('the world has email');
  const { mailSender } = new SendSwitchService(
    world.queue.access.server.store.reader,
    config.email,
  );
  await world.queue.run(
    `INSERT INTO mailTest (channel, passedSender, passedAt) VALUES ('email', '${mailSender}', 1)`,
  );
  return world;
}

/** @returns the problems, one line each. */
function listProblems(findings: readonly IDoctorFinding[]): string[] {
  return findings.map(({ code, problem }) => `${code ?? 'none'}: ${problem}`);
}

afterEach(async () => {
  await Promise.all(worlds.splice(0).map(({ queue }) => queue.close()));
});

describe('DoctorMailService (F50, task 1793)', () => {
  it('warns when one update would pass the daily limit', async () => {
    const world = await openWorld(201, { perDay: 200 });
    expect(await world.findAll()).toMatchObject([
      {
        ...{ code: 'Status/MailLimitLow', severity: 'warning' },
        problem:
          'One update goes to 201 people, but your email provider takes only 200 emails a day.',
      },
    ]);
    // Whoever has not confirmed gets no update.
    await world.queue.run("UPDATE subscriber SET state = 'unconfirmed' WHERE id = 'p1'");
    expect(await world.findAll()).toEqual([]);
    // The screen says it too.
    await world.queue.run("UPDATE subscriber SET state = 'active'");
    expect((await world.openScreen()).html).toContain('One update goes to 201 people');
  });

  it('asks for the limit when nobody has written it down', async () => {
    const world = await openWorld(1, { perDay: undefined });
    expect(await world.findAll()).toMatchObject([{ code: null, severity: 'note' }]);
  });

  it('finds a missing SPF or DMARC record', async () => {
    const world = await openWorld(1);
    expect(await world.findAll()).toEqual([]);

    world.dns.textRecords.set('larkmoor.example', ['google-site=1']);
    expect(await world.findAll()).toMatchObject([
      { code: 'Status/SenderNotVerified', severity: 'error' },
    ]);
    world.dns.textRecords.delete('_dmarc.larkmoor.example');
    expect(listProblems(await world.findAll())).toEqual([
      expect.stringContaining('larkmoor.example has no SPF record'),
      expect.stringContaining('larkmoor.example has no DMARC record'),
    ]);
    world.dns.textRecords.set('larkmoor.example', ['v=spf1 -all', 'V=SPF1 include:a.example -all']);
    expect(listProblems(await world.findAll())[0]).toContain('more than one SPF record');

    world.dns.silentNames.add('larkmoor.example');
    expect(await world.findAll()).toMatchObject([
      { code: 'Status/CheckNotMade', severity: 'note' },
    ]);
  });

  it('takes the DMARC record of the domain above', async () => {
    const world = await openWorld(1, { from: 'status@mail.larkmoor.example' });
    world.dns.textRecords.set('mail.larkmoor.example', ['v=spf1 -all']);
    expect(await world.findAll()).toEqual([]);
  });

  it('says that the mail server refuses the login', async () => {
    const world = await openWorld(1);
    const reason = '535 5.7.8 wrong password';
    const sources = {
      ...world.sources,
      checkMailLogin: (): Promise<IStatusMailOutcome> =>
        Promise.resolve({ verdict: StatusMailVerdict.pause, reason }),
    };
    const { checks } = await new DoctorService([new DoctorMailService(sources)]).run();
    expect(listProblems(checks.flatMap(({ findings }) => findings))).toEqual([
      `Status/MailPaused: No email can be sent. The mail server said: ${reason}`,
    ]);
  });

  it('checks nothing on a page without email', async () => {
    const world = await openWorld(1);
    const config = { trustedProxies: 0 };
    expect(new DoctorMailService({ ...world.sources, config }).listChecks()).toEqual([]);
  });
});

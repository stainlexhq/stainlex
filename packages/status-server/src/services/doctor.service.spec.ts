import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { MonitorFailureKind } from '@stainlex/monitor';
import {
  DatabaseUnusableException,
  type IStatusReader,
  type IStatusStatement,
  StatusConfigPart,
} from '@stainlex/status';
import { PublishTargetFault } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorLimits } from '../constants/doctor-limits.constant.js';
import { requestLimits } from '../constants/request-limits.constant.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import {
  answerWith,
  doctorAdminUrl,
  doctorServerUrl,
  DoctorWorld,
  type SiteAnswer,
  toStore,
} from '../test-support/doctor-world.spec-support.js';
import { DoctorService } from './doctor.service.js';

const adminHost = new URL(doctorAdminUrl).hostname;

const refusedConnection = {
  failure: { kind: MonitorFailureKind.network, reason: 'fetch failed: ECONNREFUSED' },
};

let world: DoctorWorld;

beforeEach(async () => {
  world = await DoctorWorld.open();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Lets the admin's address answer otherwise at every path, or at one. */
function changeAdmin(answer: SiteAnswer, path?: string): void {
  world.rule = ({ hostname, pathname }): SiteAnswer | null =>
    hostname === adminHost && (path === undefined || path === pathname) ? answer : null;
}

/** Lets nothing answer where the admin is, nor where the server itself listens. */
function stopServer(): void {
  const hosts = [adminHost, 'localhost', new URL(doctorServerUrl).hostname];
  world.rule = ({ hostname }): SiteAnswer | null =>
    hosts.includes(hostname) ? refusedConnection : null;
}

/** Runs the doctor and expects one finding. */
async function findOne(): Promise<IDoctorFinding> {
  const [first, ...others] = await world.findAll();
  expect(others).toEqual([]);
  if (first === undefined) throw new Error('Nothing was found.');
  return first;
}

function buildFault(code: string, severity: DiagnosticSeverity, message: string): IDiagnostic {
  const location = { spec: null, config: null, surface: null };
  return { ...{ code, severity, message, location }, target: null, fix: null };
}

describe('DoctorService (F50, task 1774)', () => {
  it('goes on after a check that fails', async () => {
    const failure = { code: null, severity: DiagnosticSeverity.warning, nextStep: 'Repair it.' };
    const doctor = new DoctorService([
      {
        listChecks: (): IDoctorCheck[] => [
          {
            name: 'broken',
            failure,
            run: (): Promise<never> => Promise.reject(new Error('the sentinel')),
          },
          {
            name: 'broken at once',
            failure,
            run: (): never => {
              throw new RangeError('the sentinel');
            },
          },
          { name: 'fine', failure, run: (): Promise<[]> => Promise.resolve([]) },
        ],
      },
    ]);
    const report = await doctor.run();

    expect(report.isFailing).toBe(false);
    expect(report.checks.map(({ name, findings }) => [name, findings.length])).toEqual([
      ['broken', 1],
      ['broken at once', 1],
      ['fine', 0],
    ]);
    expect(report.checks[0]?.findings[0]?.nextStep).toBe('Repair it.');
    // The text of an error that nobody wrote for people can hold a secret.
    expect(JSON.stringify(report)).not.toContain('sentinel');
  });

  it('goes on after a check that hangs, in less time than the API may take', async () => {
    expect(doctorLimits.checkTimeoutMs).toBeLessThan(requestLimits.answerTimeoutMs);
    vi.useFakeTimers();
    changeAdmin('hang', '/sign-in');
    const running = world.findAll();
    await vi.advanceTimersByTimeAsync(doctorLimits.checkTimeoutMs);

    expect(await running).toMatchObject([
      {
        ...{ code: 'Status/AdminUnreachable', severity: 'error' },
        problem: 'There was no answer within 18 seconds.',
      },
    ]);
  });

  it('says that the server is down, and since when, and does all other checks', async () => {
    stopServer();
    world.clock.advance(5 * 60_000);
    await world.writeFeed();
    const report = await world.run();

    expect(report.isFailing).toBe(true);
    const wrong = report.checks.filter(({ findings }) => findings.length > 0);
    expect(wrong).toMatchObject([
      { name: 'The admin and its sign-in page', findings: [{ code: 'Status/AdminUnreachable' }] },
    ]);
    const [down] = wrong[0]?.findings ?? [];
    expect(down?.problem).toContain('The server does not run');
    expect(down?.problem).toContain('2026-01-01 00:00 UTC');
    expect(down?.nextStep).toContain('docker compose up -d');
  });

  it('says that the server is down right after it stopped, whatever it wrote before', async () => {
    for (const adminUrl of [doctorAdminUrl, 'http://localhost:8480']) {
      world.config = { ...world.config, adminUrl };
      stopServer();
      const down = await findOne();

      expect(down, adminUrl).toMatchObject({ code: 'Status/AdminUnreachable', severity: 'error' });
      expect(down.problem, adminUrl).toContain('The server does not run');
      expect(down.problem, adminUrl).not.toContain('The server works');
    }
  });

  it('tells an address that leads nowhere from a server that is down', async () => {
    changeAdmin(answerWith(502));
    expect((await findOne()).problem).toContain('The server works, but');
    // How old the page's last sign of life is says nothing about a server that answers.
    world.clock.advance(5 * 60_000);
    await world.writeFeed();
    expect((await findOne()).problem).toContain('The server works, but');

    world.config = { ...world.config, adminUrl: 'http://localhost:8480' };
    world.rule = ({ hostname }): SiteAnswer | null =>
      hostname === 'localhost' ? refusedConnection : null;
    expect(await findOne()).toMatchObject({ code: 'Status/CheckNotMade', severity: 'note' });
  });

  it('opens the sign-in page, and says when nobody can sign in yet', async () => {
    changeAdmin(answerWith(401), '/sign-in');
    expect((await findOne()).nextStep).toContain('sign-in-link');
    changeAdmin(answerWith(404), '/sign-in');
    expect((await findOne()).problem).toContain('HTTP 404');
    changeAdmin(answerWith(503, 'unhealthy\n'), '/healthz');
    expect((await findOne()).problem).toContain('has not finished its work');
  });

  it('warns when a proxy is not trusted', async () => {
    world.config = { ...world.config, trustedProxies: 0 };
    const warning = await findOne();
    expect(warning).toMatchObject({ code: 'Status/ProxyNotTrusted', severity: 'warning' });
    expect(warning.nextStep).toContain('trustedProxies');

    world.config = { ...world.config, adminUrl: 'http://localhost:8480' };
    world.rule = ({ hostname }): SiteAnswer | null =>
      hostname === 'localhost' ? answerWith(200, 'healthy\n') : null;
    expect(await world.findAll()).toEqual([]);
    world.options = { isProxySeen: true };
    expect((await findOne()).problem).toContain('X-Forwarded-For');
  });

  it('warns when fewer addresses arrive than trustedProxies counts', async () => {
    const arrive = (count: string): void => {
      changeAdmin(answerWith(200, 'healthy\n', { 'status-forwarded-count': count }), '/healthz');
    };
    for (const count of ['1', '2']) {
      arrive(count);
      expect(await world.findAll()).toEqual([]);
    }
    arrive('0');
    expect((await findOne()).problem).toContain('no address arrives');

    world.config = { ...world.config, trustedProxies: 2 };
    arrive('1');
    const warning = await findOne();
    expect(warning).toMatchObject({ code: 'Status/ProxyNotTrusted', severity: 'warning' });
    expect(warning.problem).toContain('trustedProxies in status.yml is 2, but only 1 address');
    arrive('2');
    expect(await world.findAll()).toEqual([]);
  });

  it('passes on each fault of status.yml, and says nothing twice about what is off', async () => {
    const message = 'backupTo has the wrong form. This switches off backups, and nothing else.';
    delete world.config.backupTo;
    world.options = {
      offParts: [StatusConfigPart.backup],
      configDiagnostics: [
        buildFault('Status/ConfigInvalid', DiagnosticSeverity.error, message),
        buildFault('Status/SecretMissing', DiagnosticSeverity.error, 'F50_WEBHOOK is not set.'),
      ],
    };
    const { checks, isFailing } = await world.run();

    expect(isFailing).toBe(true);
    expect(checks[0]?.findings.map(({ problem }) => problem)).toEqual([
      message,
      'F50_WEBHOOK is not set.',
    ]);
    expect(checks.filter(({ name }) => name.includes('backups'))).toEqual([]);
  });

  it('says why the database cannot be used, once', async () => {
    const damage = new DatabaseUnusableException('/state/status.sqlite', 'it is damaged');
    world.options = { openReader: (): Promise<never> => Promise.reject(damage) };

    expect(await world.findAll()).toMatchObject([
      { code: 'Status/DatabaseUnusable', severity: 'error', problem: damage.message },
      { code: 'Status/CheckNotMade', severity: 'note' },
      { code: 'Status/CheckNotMade', severity: 'note' },
      { code: 'Status/CheckNotMade', severity: 'note' },
      { code: 'Status/CheckNotMade', severity: 'note' },
    ]);
  });

  it('names the parts of the server that do not work', async () => {
    const failingSince = Date.UTC(2025, 11, 31, 23, 50);
    const parts = [
      { part: StatusConfigPart.slackAlerts, stoppedAt: failingSince },
      { part: 'monitorHistory: the check payments', stoppedAt: failingSince },
    ];
    const publications = [{ publishedAt: null, failingSince, lastError: 'HTTP 403.' }];
    const reader: IStatusReader = {
      readAll: <TRow>({ sql }: IStatusStatement): Promise<TRow[]> => {
        const rows = sql.includes('FROM stoppedPart') ? parts : [];
        return Promise.resolve((sql.includes('FROM publication') ? publications : rows) as TRow[]);
      },
    };
    world.options = { openReader: (): Promise<IStatusReader> => Promise.resolve(reader) };
    const [publishing, slack, ...others] = await world.findAll();

    expect(others).toEqual([]);
    expect(publishing).toMatchObject({ code: 'Status/PublishFailed', severity: 'error' });
    expect(publishing?.problem).toContain('2025-12-31 23:50 UTC');
    expect(slack?.problem).toContain('eam alerts by Slack');
  });

  it('lists the changes made without the admin that wait for a decision', async () => {
    const seenAt = Date.UTC(2025, 11, 31, 23, 50);
    const conflicts = ['Payments API is archived.', null, 'x.', 'y.', 'z.'].map((reason) => {
      return { reason, seenAt };
    });
    const queries: string[] = [];
    const reader: IStatusReader = {
      readAll: <TRow>({ sql }: IStatusStatement): Promise<TRow[]> => {
        queries.push(sql);
        return Promise.resolve((sql.includes('FROM emergencyEntry') ? conflicts : []) as TRow[]);
      },
    };
    world.options = { openReader: (): Promise<IStatusReader> => Promise.resolve(reader) };
    const waiting = await findOne();

    expect(waiting).toMatchObject({ code: 'Status/EmergencyConflict', severity: 'error' });
    expect(waiting.problem).toContain('5 changes');
    expect(waiting.problem).toContain('2025-12-31 23:50 UTC: Payments API is archived.');
    expect(waiting.problem).toContain('There are 2 more.');
    expect(waiting.nextStep).toContain(`${doctorAdminUrl}/log`);
    expect(queries.filter((sql) => sql.includes('emergencyEntry'))).toContainEqual(
      expect.stringContaining("state = 'conflict'"),
    );
  });

  it('warns about a disk that is nearly full, and refuses a network disk', async () => {
    world.disk = { freeBytes: 100 * 1024 ** 2, networkKind: null };
    const low = await findOne();
    expect(low).toMatchObject({ code: 'Status/DiskNearlyFull', severity: 'warning' });
    expect(low.problem).toContain('Only 100 MB are free');
    world.disk = { freeBytes: 20 * 1024 ** 3, networkKind: 'NFS' };
    expect(await findOne()).toMatchObject({ code: 'Status/DatabaseUnusable', severity: 'error' });
  });

  it.each([
    ['behind', { date: 'Thu, 01 Jan 2026 00:10:00 GMT' }, 'about 10 minutes behind'],
    ['ahead', { date: 'Wed, 31 Dec 2025 23:55:00 GMT' }, 'about 5 minutes ahead of'],
    ['right by the age of a copy', { date: 'Wed, 31 Dec 2025 23:55:00 GMT', age: '300' }, null],
    ['right by a new time', { date: 'Thu, 01 Jan 2026 00:00:00 GMT', age: '300' }, null],
    ['not known', { date: '' }, 'could not be compared'],
  ])('knows a clock that is %s', async (_name, change, problem) => {
    world.rule = ({ hostname }, { headers }): SiteAnswer | null =>
      hostname === adminHost ? null : { headers: { ...headers, ...change } };
    const found = await world.findAll();

    expect(found.map((finding) => finding.problem)).toEqual(
      problem === null ? [] : [expect.stringContaining(problem)],
    );
    const code = change.date === '' ? 'Status/CheckNotMade' : 'Status/ClockWrong';
    expect(found.every((finding) => finding.code === code)).toBe(true);
  });
});

describe('the stores of DoctorService (F50, task 1774)', () => {
  it('says what is wrong with each store by itself', async () => {
    world.pageTarget.fault = PublishTargetFault.ignoreIfMatch;
    const careless = await findOne();
    expect(careless.code).toBe('Status/StoreWithoutConditions');
    expect(careless.nextStep).toContain('conditional writes');
    world.pageTarget.fault = PublishTargetFault.refuseChanges;
    expect(await findOne()).toMatchObject({ code: 'Status/PublishFailed', severity: 'error' });

    world.pageTarget.fault = null;
    world.backupTarget.fault = PublishTargetFault.refuseChanges;
    const backup = await findOne();
    expect(backup).toMatchObject({ code: 'Status/BackupMissing', severity: 'warning' });
    expect(backup.nextStep).toContain('STAINLEX_STATUS_BACKUP_S3_');
  });

  it('warns while there is no store for the backups', async () => {
    delete world.config.backupTo;

    expect((await findOne()).problem).toContain('no backup');
  });

  it('says that nobody has ever rehearsed, once there is a page', async () => {
    // One that a wrong clock has dated for the future, and one that is damaged, are none.
    for (const at of ['2027-01-01T00:00:00.000Z', 'yesterday']) {
      await world.recordDrill(at);
      expect((await findOne()).problem, at).toContain('Nobody has rehearsed');
    }
    world.pageTarget.files.delete('drill.json');
    expect(await findOne()).toMatchObject({ code: 'Status/DrillDue', severity: 'note' });

    world.pageTarget.files.clear();
    expect((await world.findAll()).map(({ code }) => code)).not.toContain('Status/DrillDue');
  });

  it('counts a real write without the admin that the admin has taken in as a rehearsal', async () => {
    await world.recordDrill('yesterday');
    const queries: string[] = [];
    const takenInAt = Date.UTC(2025, 11, 30, 12, 0);
    const reader: IStatusReader = {
      readAll: <TRow>({ sql }: IStatusStatement): Promise<TRow[]> => {
        queries.push(sql);
        return Promise.resolve(
          (sql.includes("state = 'takenIn'") ? [{ seenAt: takenInAt }] : []) as TRow[],
        );
      },
    };
    world.options = { openReader: (): Promise<IStatusReader> => Promise.resolve(reader) };

    const codes = async (): Promise<Array<IDoctorFinding['code']>> =>
      (await world.findAll()).map(({ code }) => code);

    expect(await codes()).not.toContain('Status/DrillDue');
    expect(queries.some((sql) => sql.includes("state = 'takenIn'"))).toBe(true);

    // Taken in long ago, it does not hide that nobody has tried it lately.
    reader.readAll = <TRow>(): Promise<TRow[]> => Promise.resolve([{ seenAt: 0 }] as TRow[]);
    expect(await codes()).toContain('Status/DrillDue');
  });

  it('says how old the last backup and the last drill are', async () => {
    const reader: IStatusReader = {
      readAll: <TRow>({ sql }: IStatusStatement): Promise<TRow[]> =>
        Promise.resolve(
          (sql.includes('FROM page') ? [{ id: 'page', name: 'Larkmoor' }] : []) as TRow[],
        ),
    };
    world.options = { openReader: (): Promise<IStatusReader> => Promise.resolve(reader) };
    const keep = async (name: string): Promise<void> => {
      const options = { contentType: 'application/vnd.sqlite3', cacheControl: '' };
      await world.backupTarget.write(name, new Uint8Array(1), options);
    };
    // One of another page, and one that a wrong clock has named for the future, are no protection.
    await keep('another/2026-01-01T00-00-00Z.sqlite');
    await keep('page/2027-01-01T00-00-00Z.sqlite');
    expect(await findOne()).toMatchObject({
      ...{ code: 'Status/BackupMissing', severity: 'warning' },
      problem: 'There is no backup of this page yet.',
    });

    await keep('page/2025-12-29T21-30-00Z.sqlite');
    const old = await findOne();
    expect(old).toMatchObject({ code: 'Status/BackupMissing', severity: 'warning' });
    expect(old.problem).toContain('50 hours old, of 2025-12-29 21:30 UTC');
    expect(old.nextStep).toContain('stainlex status backup');

    await keep('page/2025-12-31T01-00-00Z.sqlite');
    expect(await world.findAll()).toEqual([]);

    await world.recordDrill('2025-10-01T08:30:00.000Z');
    const due = await findOne();
    expect(due).toMatchObject({ code: 'Status/DrillDue', severity: 'note' });
    expect(due.problem).toContain('91 days ago, on 2025-10-01 08:30 UTC');
    expect(due.nextStep).toContain(
      'stainlex status publish --without-admin --drill --store s3://larkmoor-status',
    );
    await world.recordDrill('2025-10-04T00:00:00.000Z');
    expect(await world.findAll()).toEqual([]);

    // The store itself is one check, and what follows from it is a note of the other.
    world.backupTarget.fault = PublishTargetFault.refuseAll;
    expect(await world.findAll()).toMatchObject([
      { code: 'Status/BackupMissing', severity: 'warning' },
      { code: 'Status/CheckNotMade', severity: 'note' },
    ]);
  });

  it('warns about a gs store', async () => {
    const message = "The store gs://larkmoor opens only on Google's machines.";
    const fault = buildFault('Status/StoreOnlyFromGoogle', DiagnosticSeverity.warning, message);
    const page = {
      ...toStore('gs://larkmoor', world.pageTarget),
      checkCredentials: (): IDiagnostic => fault,
    };
    const backup = toStore('./backups', world.backupTarget);
    world.options = { stores: { page, backup, monitorHistory: [] } };
    const warning = await findOne();

    expect(warning).toMatchObject({ code: 'Status/StoreOnlyFromGoogle', problem: message });
    expect(warning.nextStep).toContain('Cloudflare R2');
    // It goes on and tries the store all the same.
    expect(world.pageTarget.calls.some(({ operation }) => operation === 'write')).toBe(true);
  });

  it('does not open a store that has half a key', async () => {
    const fault = buildFault('Status/SecretMissing', DiagnosticSeverity.error, 'Half a key.');
    const broken = {
      ...toStore('s3://larkmoor-monitor', world.monitorTarget),
      checkCredentials: (): IDiagnostic => fault,
      open: (): never => {
        throw new Error('it was opened');
      },
    };
    world.options = { stores: { page: null, backup: broken, monitorHistory: [broken] } };
    const found = await world.findAll();

    expect(found.filter(({ code }) => code === 'Status/SecretMissing')).toHaveLength(2);
    // What cannot be known without the news says so, and is not called fine.
    expect(found.filter(({ code }) => code === 'Status/CheckNotMade')).toHaveLength(2);
    expect(found).toHaveLength(4);
  });
});

describe("the monitor's news in DoctorService (F50, task 1774)", () => {
  it('says that the news is old, missing or cannot be read', async () => {
    world.clock.advance(30 * 60_000);
    await world.publish(8);
    const quiet = await findOne();
    expect(quiet).toMatchObject({ code: 'Status/FeedQuiet', severity: 'warning' });
    expect(quiet.problem).toContain('nothing since 2026-01-01 00:00 UTC');

    world.monitorTarget.files.clear();
    const [missing, ...notes] = await world.findAll();
    expect(missing?.problem).toContain('There is no status feed there');
    expect(notes.map(({ severity }) => severity)).toEqual(['note', 'note']);

    world.monitorTarget.fault = PublishTargetFault.refuseAll;
    expect((await world.findAll())[0]?.nextStep).toContain('STAINLEX_MONITOR_S3_');
  });

  it('finds a monitor feed that can be read without a key', async () => {
    const path = '/history/feed/default.json';
    const body = world.monitorTarget.files.get(path.slice(1))?.bytes;
    if (body === undefined) throw new Error('there is no news');
    for (const host of ['larkmoor-monitor.s3.amazonaws.com', 'status.larkmoor.example']) {
      world.rule = ({ hostname, pathname }): SiteAnswer | null =>
        hostname === host && pathname === path ? { ...answerWith(200), body } : null;
      const open = await findOne();
      expect(open).toMatchObject({ code: 'Status/HostsNotSeparate', severity: 'error' });
      expect(open.problem).toContain(`https://${host}${path}`);
    }

    // A page that has something for every address shows no news.
    world.rule = ({ pathname }): SiteAnswer | null =>
      pathname === path ? answerWith(200, '<html>') : null;
    expect(await world.findAll()).toEqual([]);
  });

  it('warns when the page or the admin shares a provider with a checked address', async () => {
    world.dns.nameServers.set('larkmoor.example', ['ns-12.awsdns-34.co.uk']);
    world.dns.nameServers.set('example.com', ['ns-7.awsdns-01.com']);
    const both = await world.findAll();
    expect(both).toMatchObject([
      { code: 'Status/SharedProvider', severity: 'warning' },
      { code: 'Status/SharedProvider', severity: 'warning' },
    ]);
    expect(both[0]?.problem).toContain('It has the DNS provider of api.example.com.');

    world.dns.nameServers.set('example.com', ['ns1.product-dns.example']);
    world.dns.addresses.set('status-admin.larkmoor.example', ['203.0.113.99']);
    const admin = await findOne();
    expect(admin.problem).toContain('The admin, status-admin.larkmoor.example');
    expect(admin.problem).toContain('in the same network as api.example.com');
  });

  it('says which names the DNS did not answer for', async () => {
    world.dns.silentNames.add('api.example.com');
    const unknown = await findOne();

    expect(unknown).toMatchObject({ code: 'Status/CheckNotMade', severity: 'note' });
    expect(unknown.problem).toContain('api.example.com');
  });

  it('calls nobody but the page, the admin and the stores', async () => {
    await world.run();

    expect(new Set(world.openedUrls.map((url) => new URL(url).hostname))).toEqual(
      new Set([
        'status.larkmoor.example',
        'status-admin.larkmoor.example',
        'larkmoor-monitor.s3.amazonaws.com',
      ]),
    );
  });
});

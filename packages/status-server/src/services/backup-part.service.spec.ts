import { type IStatusReader, LeaseName } from '@stainlex/status';
import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBackupService } from '../backup.module.js';
import { backupRules } from '../constants/backup-rules.constant.js';
import { TickPartOutcome } from '../enums/tick-part-outcome.enum.js';
import { LeaveRecordFailedException } from '../exceptions/leave-record-failed.exception.js';
import type { IBackupOptions } from '../interfaces/i-backup-options.js';
import type { ITestServer } from '../test-support/admin-access.spec-support.js';
import { TickWorld, until } from '../test-support/tick-world.spec-support.js';
import { AdminHealthService } from './admin-health.service.js';
import { BackupPartService } from './backup-part.service.js';
import { LastBackupService } from './last-backup.service.js';
import { TickService } from './tick.service.js';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

let world: TickWorld;
let files: InMemoryPublishTarget;
let copyCount: number;
let isCopyDamaged: boolean;
let leavesFailure: Error | null;

/** One server that does nothing but make backups. */
interface IBackupServer {
  server: ITestServer;
  lastBackup: LastBackupService;
  /** Its writer of the private store. */
  target: InMemoryPublishTarget;
  /** Does what a tick does with the part. */
  tick: () => Promise<TickPartOutcome>;
}

/** Starts a server, as one that was never there before. */
async function buildServer(): Promise<IBackupServer> {
  const { access, httpRequester, logLines } = world;
  const server = await access.openServer();
  const target = files.openWriter();
  const useCopy: IBackupOptions['useCopy'] = (use) => {
    copyCount += 1;
    return isCopyDamaged
      ? Promise.reject(new Error('sentinel: ada@example.com'))
      : server.database.useCopy(use);
  };
  const lastBackup = new LastBackupService();
  const reportFailure = (line: string): void => void logLines.push(line);
  const { store } = server;
  const part = new BackupPartService({
    ...{ reader: store.reader, lastBackup, clock: access.clock, reportFailure },
    backups: createBackupService({ files: target, useCopy }, access.clock),
    leaves: {
      run: (): Promise<void> =>
        leavesFailure === null ? Promise.resolve() : Promise.reject(leavesFailure),
    },
  });
  const alerts = access
    .buildServerModule()
    .createTeamAlertService({ store, config: {}, httpRequester, mailer: null, reportFailure });
  const ticks = new TickService([part], {
    ...{ leases: store.leases, alerts, reportFailure, heartbeat: null },
    health: new AdminHealthService(access.clock),
  });
  return { server, lastBackup, target, tick: () => ticks.runPart(part) };
}

/** Lets a server tick once a minute for some time. */
async function run({ tick }: IBackupServer, durationMs: number): Promise<void> {
  for (let passedMs = 0; passedMs < durationMs; passedMs += minuteMs) {
    world.access.clock.advance(minuteMs);
    await tick();
  }
}

/** @returns the names of the backups, the oldest first. */
function listNames(): string[] {
  return [...files.files.keys()].sort();
}

/** @returns whether a backup has every page that its own first page counts. */
function isWhole(name: string): boolean {
  const { buffer, byteLength, byteOffset } = files.files.get(name)?.bytes ?? new Uint8Array(32);
  const header = new DataView(buffer, byteOffset, byteLength);
  return byteLength === header.getUint16(16) * header.getUint32(28);
}

beforeEach(async () => {
  world = await TickWorld.open();
  await world.access.server.database.writeBatch([{ sql: 'DELETE FROM change', values: [] }]);
  files = new InMemoryPublishTarget(world.access.clock);
  copyCount = 0;
  isCopyDamaged = false;
  leavesFailure = null;
});

afterEach(async () => {
  await world.access.close();
});

describe('BackupPartService (F50, task 1769)', () => {
  it('makes one at once, then every hour in which something changed, and one a day in any case', async () => {
    const server = await buildServer();
    await run(server, 3 * hourMs);
    expect(listNames()).toHaveLength(1);

    await world.renameComponent('Event delivery');
    await run(server, 2 * minuteMs);
    expect(listNames()).toHaveLength(2);
    await world.renameComponent('Webhooks again');
    await run(server, 50 * minuteMs);
    expect(listNames()).toHaveLength(2);
    await run(server, 10 * minuteMs);
    expect(listNames()).toHaveLength(3);

    await run(server, 22 * hourMs);
    expect(listNames()).toHaveLength(3);
    await run(server, hourMs);
    expect(listNames()).toHaveLength(4);
    expect(world.logLines).toEqual([]);
  });

  it('does not count a backup that fails its check', async () => {
    const server = await buildServer();
    await server.tick();
    const madeAtMs = server.lastBackup.madeAtMs;
    expect(madeAtMs).not.toBeNull();

    isCopyDamaged = true;
    await world.renameComponent('Event delivery');
    await run(server, 23 * hourMs + 50 * minuteMs);
    expect(server.lastBackup.madeAtMs).toBe(madeAtMs);
    expect(listNames()).toHaveLength(1);
    expect(world.logLines.join('\n')).toContain('internalFault: the part backup failed.');
    expect(world.logLines.join('\n')).not.toContain('Status/BackupMissing');

    await run(server, 20 * minuteMs);
    expect(world.logLines.at(-1)).toContain('Status/BackupMissing: the part backup failed.');
    expect(world.logLines.join('\n')).not.toContain('sentinel');
    expect(world.logLines.join('\n')).not.toContain('example.com');

    isCopyDamaged = false;
    await run(server, 10 * minuteMs);
    expect(listNames()).toHaveLength(2);
    await expect(server.tick()).resolves.toBe(TickPartOutcome.done);
  });

  it('does not count a copy that the store has kept only a part of', async () => {
    const server = await buildServer();
    server.target.beforeCall = (call): Promise<void> => {
      const [file] = files.files.values();
      if (call.operation === 'list' && file !== undefined) file.bytes = file.bytes.slice(0, 100);
      return Promise.resolve();
    };

    await expect(server.tick()).resolves.toBe(TickPartOutcome.failed);

    expect(server.lastBackup.madeAtMs).toBeNull();
    expect(world.logLines.at(-1)).toContain('does not list the whole of it');
  });

  it('leaves the backups there were when it dies at any write', async () => {
    // 24 hours and 14 days with a backup are more than enough for the first one to go.
    const first = await buildServer();
    await first.tick();
    const [firstName] = listNames();
    for (let day = 1; day <= 26; day += 1) {
      world.access.clock.advance(24 * hourMs);
      await first.tick();
    }
    expect(listNames()).not.toContain(firstName);
    const before = new Map(files.files);

    for (const fault of [PublishTargetFault.refuseAll, PublishTargetFault.breakOff]) {
      for (const changesBeforeFault of [0, 1, 2]) {
        files.files.clear();
        before.forEach((file, name) => files.files.set(name, file));
        world.access.clock.advance(24 * hourMs);
        const server = await buildServer();
        server.target.fault = fault;
        server.target.changesBeforeFault = changesBeforeFault;
        await server.tick();
        // An old one goes only when the new one is there, whole.
        const lost = [...before.keys()].filter((name) => !files.files.has(name));
        const added = listNames().filter((name) => !before.has(name));
        expect(lost.length).toBeLessThanOrEqual(added.length);
        expect(added.every(isWhole)).toBe(true);

        const next = await buildServer();
        await expect(next.tick()).resolves.toBe(TickPartOutcome.done);
        expect(next.lastBackup.madeAtMs).not.toBeNull();
      }
    }
  });

  it('does not copy the database every minute for a store that refuses, and goes on when it takes one again', async () => {
    const server = await buildServer();
    server.target.fault = PublishTargetFault.refuseChanges;
    await run(server, hourMs);
    expect(copyCount).toBe(hourMs / backupRules.retryAfterMs);
    expect(listNames()).toEqual([]);

    server.target.fault = null;
    await run(server, 10 * minuteMs);
    expect(listNames()).toHaveLength(1);
  });

  it('keeps its backups when the store does not let any be deleted, and says so once a backup', async () => {
    const server = await buildServer();
    await server.tick();
    world.access.clock.advance(24 * hourMs);
    await server.tick();
    const [oldName] = listNames();
    const old = files.files.get(oldName ?? '');
    if (old === undefined) throw new Error('There is a backup.');
    for (let minute = 10; minute < 20; minute += 1) {
      files.files.set(
        `${oldName?.split('/')[0] ?? ''}/2026-01-01T00-${String(minute)}-00Z.sqlite`,
        old,
      );
    }
    files.files.set('somebody/elses.txt', old);
    world.access.clock.advance(24 * hourMs);
    server.target.changesBeforeFault = 1;
    server.target.fault = PublishTargetFault.refuseChanges;

    // The list after the write is a read, and still works.
    await expect(server.tick()).resolves.toBe(TickPartOutcome.done);

    expect(world.logLines).toEqual([
      'The backup was made. Old backups that the store did not let be deleted: 9.',
    ]);
    server.target.fault = null;
    world.access.clock.advance(24 * hourMs);
    await server.tick();
    expect(listNames()).toHaveLength(6);
    expect(listNames()).toContain('somebody/elses.txt');
  });

  it('makes one backup between two servers', async () => {
    const servers = [await buildServer(), await buildServer()] as const;
    await Promise.all(servers.map(({ tick }) => tick()));
    await run(servers[1], minuteMs);
    expect(listNames()).toHaveLength(1);

    await world.renameComponent('Event delivery');
    world.access.clock.advance(hourMs);
    await servers[0].tick();
    await run(servers[1], 5 * minuteMs);

    expect(listNames()).toHaveLength(2);
    expect(servers[1].lastBackup.madeAtMs).toBe(servers[0].lastBackup.madeAtMs);
  });

  it('is not held up by a backup that a wrong clock has named for the future', async () => {
    const server = await buildServer();
    await server.tick();
    world.access.clock.advance(-48 * hourMs);

    await server.tick();
    await run(server, 5 * minuteMs);

    expect(listNames()).toHaveLength(2);
    expect(server.lastBackup.madeAtMs).toBeLessThanOrEqual(world.access.clock.now().getTime());
  });

  it('makes one copy for a store that hangs, however many ticks pass', async () => {
    let letGo: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (letGo = resolve));
    const { server } = await buildServer();
    const target = files.openWriter();
    target.beforeCall = ({ operation }): Promise<void> =>
      operation === 'write' ? gate : Promise.resolve();
    const reader: IStatusReader = server.store.reader;
    const part = new BackupPartService({
      ...{ reader, lastBackup: new LastBackupService(), clock: world.access.clock },
      backups: createBackupService(
        {
          files: target,
          useCopy: (use): Promise<void> => {
            copyCount += 1;
            return server.database.useCopy(use);
          },
        },
        world.access.clock,
      ),
      leaves: { run: (): Promise<void> => Promise.resolve() },
      reportFailure: (): void => undefined,
    });
    // What the tick does after it has stopped waiting: it calls the part again.
    const ticks = [part.run()];
    await until(() => target.calls.some(({ operation }) => operation === 'write'));
    ticks.push(part.run(), part.run());
    letGo();
    await Promise.all(ticks);

    expect(copyCount).toBe(1);
    expect(listNames()).toHaveLength(1);
  });

  it('makes the backup and says so when only the notes about who left do not work', async () => {
    const server = await buildServer();
    leavesFailure = new LeaveRecordFailedException('The note was not taken.', 'HTTP 403.');
    await expect(server.tick()).resolves.toBe(TickPartOutcome.failed);

    expect(listNames()).toHaveLength(1);
    expect(world.logLines).toEqual([
      'leaveRecordFailed: the part backup failed. The note was not taken. HTTP 403.',
    ]);
    leavesFailure = null;
    await expect(server.tick()).resolves.toBe(TickPartOutcome.done);
  });

  it('waits for the set-up', async () => {
    const { server, tick } = await buildServer();
    await server.database.writeBatch(
      ['PRAGMA defer_foreign_keys = ON', 'DELETE FROM page'].map((sql) => ({ sql, values: [] })),
    );

    await expect(tick()).resolves.toBe(TickPartOutcome.done);

    expect(listNames()).toEqual([]);
    expect(await server.store.leases.take(LeaseName.backup)).not.toBeNull();
  });
});

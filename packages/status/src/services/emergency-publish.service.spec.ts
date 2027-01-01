import { describe, expect, it } from 'vitest';

import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { PublishResult } from '../enums/publish-result.enum.js';
import { EmergencyFieldRefusedException } from '../exceptions/emergency-field-refused.exception.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import { MomentOutOfRangeException } from '../exceptions/moment-out-of-range.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import {
  createBrokenDayModel,
  EmergencyStore,
} from '../test-support/emergency-store.spec-support.js';
import { PublishTargetFault } from '../test-support/in-memory-publish-target.spec-support.js';
import { type IStop, ProcessSwitch } from '../test-support/process-switch.spec-support.js';
import {
  readFiles,
  readLive,
  readManifest,
  toBody,
} from '../test-support/publish-pass-fixture.spec-support.js';
import { resolvePublishHeaders } from './publish-headers.function.js';

const { majorOutage, operational } = ComponentStatus;
const jsonHeaders = resolvePublishHeaders('publish.json');

/** Asks for a new incident on the webhooks. */
const openRequest: IEmergencyRequest = {
  incidentId: null,
  change: {
    action: EmergencyAction.openIncident,
    fields: {
      ...{ name: 'Webhooks fail', state: IncidentState.investigating, message: 'We are looking.' },
      components: [{ id: 'webhooks0001', status: majorOutage }],
    },
  },
};

/** Asks to resolve the incident the admin opened. */
const resolveRequest: IEmergencyRequest = {
  incidentId: 'outage000001',
  change: { action: EmergencyAction.resolve, fields: { message: 'It is over.' } },
};

/**
 * Lets a laptop lose its connection at one write, and expects that the next command line shows what is on record, once.
 *
 * @returns whether it was stopped; not when the command makes fewer writes.
 */
async function isStoppedAndMended(stop: IStop): Promise<boolean> {
  const store = await EmergencyStore.open();
  const processSwitch = new ProcessSwitch(stop);
  const outcome = await store
    .createPublisher(1, processSwitch.wrapTarget(store.target))
    .write(openRequest)
    .catch((error: unknown) => error);
  const { isStopped } = processSwitch;
  const isOnRecord = (await store.target.list('emergency/')).length === 1;
  expect(isOnRecord).toBe(stop.atWrite > 1 || stop.isWritten);
  if (stop.atWrite === 1) expect(outcome).toBeInstanceOf(PublishFailedException);
  else expect(outcome).toMatchObject({ failure: isStopped ? {} : null });

  store.clock.nowMs += 120_000;
  const { waitingFileIds } = await store.createPublisher(2).publish();
  expect(waitingFileIds).toEqual([]);
  const { events } = await store.readModel();
  const shown = events.filter(({ name }) => name === 'Webhooks fail');
  expect(shown, `stopped at write ${String(stop.atWrite)}`).toHaveLength(isOnRecord ? 1 : 0);
  const { files, serial } = await readManifest(store.target);
  const tags = new Map((await store.target.list('')).map(({ entityTag, key }) => [key, entityTag]));
  for (const [key, { entityTag }] of Object.entries(files)) expect(tags.get(key)).toBe(entityTag);
  expect((await readLive(store.target)).serial).toBe(serial);
  return isStopped;
}

describe('writing without the admin (F50, task 1738)', () => {
  it('puts an incident on the page, and keeps everything only the admin can draw', async () => {
    const store = await EmergencyStore.open();
    const before = await readManifest(store.target);
    // A page that left the model long ago, which only the admin can draw.
    const oldFile = { sha256: 'a'.repeat(64), entityTag: '"old"' };
    // One of them has an id as Instatus makes them.
    const longId = 'cl9x2m1q8zp0000k3j9xabcde1';
    const longKeys = [`incidents/${longId}`, `api/v2/incidents/${longId}.json`];
    const files = {
      ...before.files,
      ...Object.fromEntries(longKeys.map((key) => [key, oldFile])),
      'incidents/oldincident1': oldFile,
      'history/2025-01': oldFile,
    };
    const manifest = JSON.stringify({ ...before, files, images: before.images });
    await store.target.write('publish.json', toBody(manifest), jsonHeaders);

    const outcome = await store.createPublisher().write(openRequest);

    const id = outcome.file.incidentId;
    expect(outcome).toMatchObject({
      publicAddress: `https://status.example.com/incidents/${String(id)}`,
      publication: { result: PublishResult.published, diagnostics: [], waitingFileIds: [] },
      failure: null,
    });
    const after = await readManifest(store.target);
    expect(after).toMatchObject({
      writer: 'cli',
      generator: '9.9.9',
      adminChangeMark: 'lastchange01',
    });
    expect(after.files['incidents/oldincident1']).toEqual(oldFile);
    for (const key of longKeys) expect(after.files[key], key).toEqual(oldFile);
    expect(after.files['history/2025-01']).toEqual(oldFile);
    expect(after.dropped).toHaveProperty([`site/${before.site}.json`]);
    expect(await readLive(store.target)).toMatchObject({ serial: after.serial, writer: 'cli' });
    const pages = await readFiles(store.target);
    expect(pages.get('index.html')).toContain('Webhooks fail');
    expect(pages.get(`incidents/${String(id)}`)).toContain('We are looking.');
    expect(pages.has(`site/${before.site}.json`)).toBe(true);
    expect([...pages.keys()].filter((key) => key.startsWith('passes/'))).toEqual([]);
    const { components, emergencyIds } = await store.readModel();
    expect(emergencyIds).toEqual([outcome.file.id]);
    expect(components.map(({ shownStatus }) => shownStatus)).toEqual([
      ...[ComponentStatus.partialOutage, majorOutage],
    ]);
  });

  it('lets an imported day win over an outage from before the import, as the admin will', async () => {
    const model = createBrokenDayModel();
    // From the day before the first of the model, which is over by the time of the command.
    const run = { day: '2026-10-01', dayCount: 80, majorSeconds: 0, partialSeconds: 0 };
    const store = await EmergencyStore.open({
      ...model,
      components: model.components.map((component) =>
        component.uptime === null || component.id !== 'webhooks0001'
          ? component
          : { ...component, uptime: { ...component.uptime, importedDays: [run] } },
      ),
    });
    store.clock.nowMs += 86_400_000;

    const { change, incidentId } = openRequest;
    const fields = { ...change.fields, startedAt: '2026-12-18T00:00:00.000Z' };
    await store.createPublisher().write({
      incidentId,
      change: { action: EmergencyAction.openIncident, fields } as IEmergencyRequest['change'],
    });

    const { components } = await store.readModel();
    const uptime = components.find(({ id }) => id === 'webhooks0001')?.uptime;
    // Its first day has left the 90 days. 1 October and 79 days after it end on 19 December.
    expect(uptime?.importedDays).toEqual([{ ...run, day: '2026-10-02', dayCount: 79 }]);
    expect(uptime?.runs).toEqual([{ firstDay: '2026-12-20', dayCount: 11, status: majorOutage }]);
  });

  it('goes on when somebody records a change after its commit', async () => {
    const store = await EmergencyStore.open();
    const laptop = store.target.openWriter();
    const { file } = await store.createPublisher(5).write(openRequest);
    const late = { ...file, id: 'late00000001', incidentId: 'lateincident' };
    laptop.beforeCall = async ({ key, operation }): Promise<void> => {
      if (operation !== 'read' || key !== 'live.json') return;
      laptop.beforeCall = null;
      // Its command dies right after this.
      await store.putFile(late, late.id);
    };
    const { publication } = await store.createPublisher(6, laptop).write(resolveRequest);
    expect(publication).toMatchObject({ result: PublishResult.published, waitingFileIds: [] });
    expect((await store.readModel()).events.map(({ id }) => id)).toContain('lateincident');
  });

  it('does not name an older page to the open pages than somebody has since', async () => {
    const store = await EmergencyStore.open();
    const laptop = store.target.openWriter();
    let isOvertaken = false;
    laptop.beforeCall = async ({ operation }): Promise<void> => {
      if (operation !== 'list' || isOvertaken) return;
      isOvertaken = true;
      // Another laptop publishes between the first read and the listing, and dies before its last step.
      const other = new ProcessSwitch();
      const target = other.wrapTarget(store.target);
      const publisher = store.createPublisher(7, {
        ...target,
        delete: () => Promise.reject(new Error('The process was killed.')),
      });
      await publisher.write(openRequest);
    };
    await store.createPublisher(8, laptop).publish();
    const { serial } = await readManifest(store.target);
    expect((await readLive(store.target)).serial).toBe(serial);
  });

  it('keeps the own style, header, footer and images of the team as they were published', async () => {
    const model = createBrokenDayModel();
    const look = {
      ...{ logoKey: 'assets/logo1.png', darkLogoKey: 'assets/dark1.png' },
      ...{ customCss: 'h1 { color: teal }', customHeaderHtml: '<p>Our header</p>' },
      customFooterHtml: '<p>Our footer</p>',
    };
    const store = await EmergencyStore.open({ ...model, page: { ...model.page, ...look } });
    const before = await readManifest(store.target);
    await store.createPublisher().write(openRequest);

    const after = await readManifest(store.target);
    expect(after.images).toEqual(['assets/logo1.png', 'assets/dark1.png']);
    expect((await store.readModel()).page).toMatchObject(look);
    const listAssets = ({ files }: IPublishManifest): string[] =>
      Object.keys(files).filter((key) => key.startsWith('assets/'));
    expect(listAssets(after)).toEqual(listAssets(before));
    const pages = await readFiles(store.target);
    const styles = [...pages].filter(([key]) => key.endsWith('.css')).map(([, text]) => text);
    expect(styles).toContain('h1 { color: teal }');
    expect(pages.get('index.html')).toContain('Our header');
    expect(pages.get('index.html')).toContain('Our footer');
  });

  it('refuses a private field by name with EmergencyFieldRefused', async () => {
    const store = await EmergencyStore.open();
    const { change } = openRequest;
    const privateNames = ['note', 'metadata', 'tell', 'impact', 'authorName'];
    for (const name of privateNames) {
      const fields = { ...change.fields, [name]: 'MarkedPrivateText' };
      const refusal: unknown = await store
        .createPublisher()
        .write({ incidentId: null, change: { ...change, fields } as typeof change })
        .catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(EmergencyFieldRefusedException);
      expect(refusal).toMatchObject({ code: 'Status/EmergencyFieldRefused', fieldName: name });
      expect(String(refusal)).not.toContain('MarkedPrivateText');
    }
    // One level down, too, and a field that another action takes.
    const components = [{ id: 'webhooks0001', status: majorOutage, note: 'MarkedPrivateText' }];
    const nested = { ...change, fields: { ...change.fields, components } } as typeof change;
    const foreign = {
      ...resolveRequest,
      change: { ...resolveRequest.change, fields: { message: 'Over.', state: 'resolved' } },
    } as IEmergencyRequest;
    for (const request of [{ incidentId: null, change: nested }, foreign]) {
      await expect(store.createPublisher().rehearse(request)).rejects.toThrow(
        EmergencyFieldRefusedException,
      );
    }
    expect(JSON.stringify([...(await readFiles(store.target))])).not.toContain('MarkedPrivate');
    expect(await store.target.list('emergency/')).toEqual([]);
  });

  it('gives the update the same id the admin will give it', async () => {
    const store = await EmergencyStore.open();
    const opened = await store.createPublisher().write(openRequest);
    const { file } = await store.createPublisher(2).write({
      incidentId: opened.file.incidentId,
      change: { action: EmergencyAction.addUpdate, fields: { message: 'A disk is full.' } },
    });
    // The admin takes a file in with the ids of `emergency-fields.function.ts`, which the random sequences compare.
    const { id, updates } = await store.requireEvent(opened.file.incidentId);
    expect(id).toBe(opened.file.incidentId);
    expect(updates.map((update) => update.id)).toEqual([file.id, opened.file.id]);
  });

  it('puts a late file in its place by time', async () => {
    const store = await EmergencyStore.open();
    const late = await store.createPublisher(3).rehearse({
      incidentId: 'outage000001',
      change: {
        action: EmergencyAction.addUpdate,
        fields: { message: 'A server stopped.', state: IncidentState.identified },
      },
    });
    store.clock.nowMs += 120_000;
    await store.createPublisher().write(resolveRequest);
    // The file of the first person arrives only now, on a slow line.
    await store.putFile(late.file, late.file.id);

    const outcome = await store.createPublisher().publish();

    expect(outcome).toMatchObject({ result: PublishResult.published, waitingFileIds: [] });
    const event = await store.requireEvent('outage000001');
    expect(event.updates.map(({ text }) => text)).toEqual([
      ...['It is over.', 'A server stopped.', 'We are looking into it.'],
    ]);
    expect(event.state).toBe(IncidentState.resolved);
    expect((await store.readModel()).overallStatus).toBe('All Systems Operational');
  });

  it('does not reopen an incident with a text that was written while somebody resolved it', async () => {
    const store = await EmergencyStore.open();
    const resolving = await store.createPublisher(3).rehearse(resolveRequest);
    store.clock.nowMs += 500;
    await store.createPublisher().write({
      incidentId: 'outage000001',
      change: { action: EmergencyAction.addUpdate, fields: { message: 'Still looking.' } },
    });
    await store.putFile(resolving.file, resolving.file.id);
    await store.createPublisher().publish();

    const event = await store.requireEvent('outage000001');
    expect(event.state).toBe(IncidentState.resolved);
    expect(event.updates.map(({ state }) => state)).toEqual([
      ...['resolved', 'resolved', 'investigating'],
    ]);
  });

  it('resolves an incident from a laptop whose clock is behind', async () => {
    const store = await EmergencyStore.open();
    store.clock.nowMs = Date.parse('2026-12-29T14:00:00.000Z');
    const { file } = await store.createPublisher().write(resolveRequest);

    expect(file.at).toBe('2026-12-29T14:44:00.001Z');
    const { components } = await store.readModel();
    expect(components[0]?.shownStatus).toBe(operational);
    expect((await store.requireEvent('outage000001')).state).toBe(IncidentState.resolved);
  });

  it('refuses what does not fit the page before anything is written', async () => {
    const store = await EmergencyStore.open();
    await store.createPublisher().write(resolveRequest);
    const count = (await store.target.list('')).length;
    const attempts: ReadonlyArray<readonly [string, IEmergencyRequest]> = [
      ['Status/TargetMissing', { ...resolveRequest, incidentId: 'nothinghere1' }],
      [
        'Status/ChangeRefused',
        {
          incidentId: 'outage000001',
          change: {
            action: EmergencyAction.addUpdate,
            fields: { message: 'It is back.', state: IncidentState.identified },
          },
        },
      ],
      [
        'Status/ChangeRefused',
        {
          incidentId: 'upgrade00001',
          change: { action: EmergencyAction.finishDowntime, fields: {} },
        },
      ],
      [
        'Status/TargetMissing',
        {
          incidentId: null,
          change: {
            action: EmergencyAction.setComponent,
            fields: { componentId: 'nothinghere1', status: operational },
          },
        },
      ],
    ];
    for (const [code, request] of attempts) {
      await expect(store.createPublisher(5).write(request)).rejects.toMatchObject({ code });
    }
    expect(await store.target.list('')).toHaveLength(count);
  });

  it('refuses to open something in a year outside 2000 to 2100 before anything is written', async () => {
    const store = await EmergencyStore.open();
    const before = await readFiles(store.target);
    const incident = { name: 'Old', state: IncidentState.investigating, message: 'x' };
    const downtime = { name: 'Upgrade', message: 'x' };
    const requests: Array<IEmergencyRequest['change']> = [
      {
        action: EmergencyAction.openIncident,
        fields: { ...incident, startedAt: '0206-12-29T10:00:00.000Z' },
      },
      {
        action: EmergencyAction.addDowntime,
        fields: {
          ...downtime,
          scheduledFor: '2101-01-01T00:00:00.000Z',
          scheduledUntil: '2101-01-01T01:00:00.000Z',
        },
      },
      {
        action: EmergencyAction.addDowntime,
        fields: {
          ...downtime,
          scheduledFor: '2027-01-10T22:00:00.000Z',
          scheduledUntil: '2207-01-10T23:00:00.000Z',
        },
      },
    ];
    for (const change of requests) {
      await expect(
        store.createPublisher().write({ incidentId: null, change }),
      ).rejects.toBeInstanceOf(MomentOutOfRangeException);
    }
    expect(await readFiles(store.target)).toEqual(before);
  });

  it('calls a downtime off, so that nothing starts in the evening', async () => {
    const store = await EmergencyStore.open();
    await store.createPublisher().write({
      incidentId: 'upgrade00001',
      change: { action: EmergencyAction.cancelDowntime, fields: {} },
    });
    const { state, updates } = await store.requireEvent('upgrade00001');
    expect([state, updates[0]?.text]).toEqual(['cancelled', 'This maintenance was cancelled.']);
  });
});

describe('writing without the admin when something is in the way (F50, task 1738)', () => {
  it('stops at a newer model and prints the npx line', async () => {
    const store = await EmergencyStore.open();
    const manifest = await readManifest(store.target);
    const key = `site/${manifest.site}.json`;
    const written = JSON.stringify({ ...manifest, generator: '12.1.0' });
    await store.target.write('publish.json', toBody(written), jsonHeaders);
    await store.target.write(
      key,
      toBody(JSON.stringify({ schemaVersion: siteModelVersion + 1 })),
      jsonHeaders,
    );
    const line = 'npx @stainlex/cli@12.1.0 status incident open "Card payments fail"';

    const expectStop = async (): Promise<void> => {
      const refusal: unknown = await store
        .createPublisher()
        .write(openRequest)
        .catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(ModelTooNewException);
      expect(refusal).toMatchObject({ code: 'Status/ModelTooNew', commandLine: line });
      expect(String(refusal)).toContain(line);
      expect(await store.target.list('emergency/')).toEqual([]);
    };
    await expectStop();
    // The same when `publish.json` itself has a newer form.
    const newer = JSON.stringify({ schemaVersion: 2, generator: '12.1.0' });
    await store.target.write('publish.json', toBody(newer), jsonHeaders);
    await expectStop();
  });

  it('never tells a person to make a change twice that is on record', async () => {
    const store = await EmergencyStore.open();
    const target = store.target.openWriter();
    let isPublishedByNewer = false;
    target.beforeCall = async ({ key, operation }): Promise<void> => {
      if (operation !== 'read' || key !== 'publish.json' || isPublishedByNewer) return;
      if ((await store.target.list('emergency/')).length === 0) return;
      isPublishedByNewer = true;
      const newer = JSON.stringify({ schemaVersion: 2, generator: '12.1.0' });
      await store.target.write('publish.json', toBody(newer), jsonHeaders);
    };
    const { failure } = await store.createPublisher(1, target).write(openRequest);
    expect(failure).toMatchObject({
      ...{ code: 'Status/ModelTooNew' },
      commandLine: 'npx @stainlex/cli@12.1.0 status publish --without-admin',
    });
  });

  it('writes nothing public in a drill', async () => {
    const store = await EmergencyStore.open();
    const before = await readFiles(store.target);
    const drillSwitch = new ProcessSwitch({ atWrite: 1, isWritten: false });
    const drill = store.createPublisher(1, drillSwitch.wrapTarget(store.target));

    const { file, keys, publicAddress } = await drill.rehearse(openRequest);

    expect(drillSwitch.calls.filter((call) => /^(?:write|delete) /.test(call))).toEqual([]);
    expect(await readFiles(store.target)).toEqual(before);
    // The same command without the drill writes just what the drill said.
    const realSwitch = new ProcessSwitch();
    const real = store.createPublisher(1, realSwitch.wrapTarget(store.target));
    const outcome = await real.write(openRequest);
    expect(outcome).toMatchObject({ file, publicAddress });
    expect(realSwitch.writtenKeys).toEqual(keys);
  });

  it('shows the change after a stop at every write, and never twice', async () => {
    for (const isWritten of [false, true]) {
      let atWrite = 1;
      while (await isStoppedAndMended({ atWrite, isWritten })) atWrite += 1;
      expect(atWrite).toBeGreaterThan(10);
    }
  });

  it('writes the record once when only the answer was lost', async () => {
    const store = await EmergencyStore.open();
    const target = store.target.openWriter();
    let isFirst = true;
    target.beforeCall = ({ operation }): Promise<void> => {
      target.fault = operation === 'write' && isFirst ? PublishTargetFault.breakOff : null;
      if (operation === 'write') isFirst = false;
      return Promise.resolve();
    };
    const { failure } = await store.createPublisher(1, target).write(openRequest);
    expect(failure).toBeNull();
    expect(await store.target.list('emergency/')).toHaveLength(1);
  });

  it('leaves a file it cannot read, names it, and shows the others', async () => {
    const store = await EmergencyStore.open();
    await store.putFile('{"schemaVersion":2}', 'fromnewercli');
    await store.putFile('not json', 'damagedfile1');
    const { publication } = await store.createPublisher().write(openRequest);
    expect(publication).toMatchObject({
      ...{ result: PublishResult.published, waitingFileIds: ['damagedfile1', 'fromnewercli'] },
    });
    expect(await store.target.list('emergency/')).toHaveLength(3);
    // A second run finds nothing to do, however many files wait.
    expect((await store.createPublisher().publish()).result).toBe(PublishResult.unchanged);
  });

  it('says so when the store holds no page', async () => {
    const store = await EmergencyStore.open();
    await store.target.delete('publish.json');
    await expect(store.createPublisher().write(openRequest)).rejects.toThrow(
      'a page must have been published there before',
    );
    expect(await store.target.list('emergency/')).toEqual([]);
  });

  it('draws the days of today when the admin has been away for two days', async () => {
    const store = await EmergencyStore.open();
    store.clock.nowMs += 2 * 86_400_000;
    expect((await store.createPublisher().publish()).result).toBe(PublishResult.published);
    const { changedAtMs, days, events } = await store.readModel();
    expect(days).toEqual({ firstDay: '2026-10-03', lastDay: '2026-12-31' });
    expect(changedAtMs).toBe(Date.parse('2026-12-29T14:44:00.000Z'));
    expect(events).toHaveLength(2);
    expect((await store.createPublisher().publish()).result).toBe(PublishResult.unchanged);
  });

  it('finishes what the admin meant to delete at once, and leaves the model it replaces itself', async () => {
    const store = await EmergencyStore.open();
    const before = await readManifest(store.target);
    const [withdrawn, styleKey] = [`site/${'a'.repeat(64)}.json`, `assets/${'b'.repeat(32)}.css`];
    for (const key of [withdrawn, styleKey]) {
      await store.target.write(key, toBody('{}'), jsonHeaders);
    }
    const dropped = { [withdrawn]: 0, [styleKey]: store.clock.nowMs };
    const manifest = JSON.stringify({ ...before, dropped });
    await store.target.write('publish.json', toBody(manifest), jsonHeaders);

    await store.createPublisher().write(openRequest);

    const keys = [...(await readFiles(store.target)).keys()];
    expect(keys).not.toContain(withdrawn);
    expect(keys).toEqual(expect.arrayContaining([styleKey, `site/${before.site}.json`]));
  });
});

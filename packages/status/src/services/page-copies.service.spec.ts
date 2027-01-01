import type { ITimer } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { publishTimes } from '../constants/publish-times.constant.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import { emergencyValidators } from '../test-support/emergency-page.spec-support.js';
import { EmergencyStore } from '../test-support/emergency-store.spec-support.js';
import { readManifest, toBody } from '../test-support/publish-pass-fixture.spec-support.js';
import { PageCopiesService } from './page-copies.service.js';

/** The list of an edition whose model is gone. */
async function createOlderList(store: EmergencyStore): Promise<Uint8Array<ArrayBuffer>> {
  const manifest = await readManifest(store.target);
  return toBody(JSON.stringify({ ...manifest, serial: 1, site: 'a'.repeat(64) }));
}

describe('PageCopiesService (F50)', () => {
  it('reads the list again when a CDN gives an older one, once no older copy can be left', async () => {
    const store = await EmergencyStore.open();
    const olderList = await createOlderList(store);
    const waits: number[] = [];
    const timer: ITimer = {
      wait: (durationMs) => {
        waits.push(durationMs);
        return Promise.resolve();
      },
    };
    const publicSource: IPageFileSource = {
      address: 'https://status.example.com',
      readBytes: (key) =>
        key === 'publish.json' && waits.length === 0
          ? Promise.resolve(olderList)
          : store.target.readBytes(key),
    };
    const pageCopies = new PageCopiesService(emergencyValidators.siteModel, timer);

    const { copies, faults } = await pageCopies.findCopies({ oldStore: null, publicSource });

    expect(faults).toEqual([]);
    expect(copies[0]?.manifest).toEqual(await readManifest(store.target));
    expect(waits).toEqual([publishTimes.cachedCopyMs]);
  });

  it('says that the model is missing when the list stays the same', async () => {
    const store = await EmergencyStore.open();
    const olderList = await createOlderList(store);
    const publicSource: IPageFileSource = {
      address: 'https://status.example.com',
      readBytes: (key) => Promise.resolve(key === 'publish.json' ? olderList : null),
    };
    const timer: ITimer = { wait: () => Promise.resolve() };
    const pageCopies = new PageCopiesService(emergencyValidators.siteModel, timer);

    const { copies, faults } = await pageCopies.findCopies({ oldStore: null, publicSource });

    expect(copies).toEqual([]);
    expect(faults[0]).toContain(`there is no site/${'a'.repeat(64)}.json`);
  });
});

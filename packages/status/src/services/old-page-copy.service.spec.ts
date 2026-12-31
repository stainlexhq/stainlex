import { beforeEach, describe, expect, it } from 'vitest';

import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { InMemoryPublishTarget } from '../test-support/in-memory-publish-target.spec-support.js';
import { readFiles, toBody } from '../test-support/publish-pass-fixture.spec-support.js';
import { SettableClock } from '../test-support/status-store-fixture.spec-support.js';
import { OldPageCopyService } from './old-page-copy.service.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { planDocuments } from './publish-plan.service.js';

/** An id as Instatus makes them. */
const longId = 'cl9x2m1q8zp0000k3j9xabcde1';
const pageKeys = [`api/v2/incidents/${longId}.json`, 'history/2025-03', `incidents/${longId}`];

/** @returns a database without a page, which has, or had, some incidents. */
function createReader(knownIds: readonly string[]): IStatusReader {
  return {
    readAll: <TRow>({ sql }: IStatusStatement) =>
      Promise.resolve(
        (sql.includes('FROM incident') ? knownIds.map((id) => ({ id })) : []) as TRow[],
      ),
  };
}

describe('OldPageCopyService (F50, task 1907)', () => {
  let source: InMemoryPublishTarget;
  let target: InMemoryPublishTarget;

  beforeEach(async () => {
    source = new InMemoryPublishTarget(new SettableClock());
    target = new InMemoryPublishTarget(new SettableClock());
    const documents = pageKeys.map((key) => ({
      ...{ key, stage: PublishStage.pages },
      body: toBody(`<a href="/incidents/${longId}">Exports were late</a>`),
    }));
    const planned = await planDocuments(documents);
    for (const { body, key } of planned) await source.write(key, body, resolvePublishHeaders(key));
    const files = Object.fromEntries(
      planned.map(({ key, sha256 }) => [key, { sha256, entityTag: '"a"' }]),
    );
    const manifest = {
      schemaVersion: 1,
      serial: 1,
      changedAtMs: 0,
      files,
      dropped: {},
      images: [],
    };
    const body = toBody(JSON.stringify(manifest));
    await source.write('publish.json', body, resolvePublishHeaders('publish.json'));
  });

  /** Copies what a database that knows some incidents cannot draw. @returns the keys the new store has. */
  async function copyFor(knownIds: readonly string[]): Promise<string[]> {
    const reader = createReader(knownIds);
    await new OldPageCopyService().copyMissing({
      ...{ pageId: 'page', reader, target, isTakingIn: false },
      source: {
        address: 'https://status.example.com',
        readBytes: (key) => source.readBytes(key),
      },
    });
    return [...(await readFiles(target)).keys()].sort();
  }

  it('copies the page of a long id whole', async () => {
    expect(await copyFor([])).toEqual(pageKeys);
    expect(await readFiles(target)).toEqual(
      await readFiles(source, (key) => key !== 'publish.json'),
    );
  });

  it('copies no page and no month of an incident with a long id that the database knows', async () => {
    expect(await copyFor([longId])).toEqual([]);
  });
});

import { describe, expect, it, vi } from 'vitest';

import { PublishStage } from '../enums/publish-stage.enum.js';
import { InMemoryPublishTarget } from '../test-support/in-memory-publish-target.spec-support.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { PublishWriteService } from './publish-write.service.js';

describe('PublishWriteService (F50, task 1735)', () => {
  it('waits for every write under way before it reports the one that failed', async () => {
    const target = new InMemoryPublishTarget();
    let landLate: () => void = () => undefined;
    const isLandingLate = new Promise<void>((resolve) => {
      landLate = resolve;
    });
    target.beforeCall = ({ key }): Promise<void> =>
      key === 'history' ? Promise.reject(new Error('Access denied.')) : isLandingLate;

    let isReported = false;
    const files = ['history', 'uptime'].map((key) => ({
      ...{ key, sha256: '', stage: PublishStage.pages, body: new TextEncoder().encode(key) },
    }));
    const writing = new PublishWriteService(target)
      .writeFiles(files, null)
      .catch((error: unknown) => {
        isReported = true;
        return error;
      });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    // A pass that ended now would let the next one begin, and the late write would land on top of it.
    expect(isReported).toBe(false);

    landLate();
    expect(String(await writing)).toContain('could not write "history"');
    expect([...target.files.keys()]).toEqual(['uptime']);
  });

  it.each([
    ['gives other tags than it compares with', 'W/"other"'],
    ['is late', '"of-the-edition-before"'],
  ])('replaces a page in a store whose listing %s', async (_name, listedTag) => {
    const target = new InMemoryPublishTarget();
    const write = (text: string): Promise<string | null> =>
      target.write('history', new TextEncoder().encode(text), resolvePublishHeaders('history'));
    await write('old');
    const service = new PublishWriteService(target);
    const { files, ...listing } = await service.listStore();
    const [listed] = files.values();
    if (listed === undefined) throw new Error('Nothing is listed.');
    const stale = { ...listed, entityTag: listedTag };
    vi.spyOn(target, 'list').mockResolvedValue([stale]);

    const page = { key: 'history', sha256: '', stage: PublishStage.pages };
    const tags = await service.writeFiles([{ ...page, body: new TextEncoder().encode('new') }], {
      listing: { ...listing, files: new Map([[stale.key, stale]]) },
      isCurrent: () => Promise.resolve(true),
    });

    expect(tags).not.toBeNull();
    expect((await target.read('history'))?.text).toBe('new');
  });
});

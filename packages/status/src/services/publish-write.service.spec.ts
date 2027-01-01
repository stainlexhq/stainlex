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

  it('writes 32 files at a time, one slow file holding up no other, and each stage after the one before', async () => {
    const target = new InMemoryPublishTarget();
    const answers = new Map<string, () => void>();
    target.beforeCall = ({ key }): Promise<void> =>
      new Promise((resolve) => answers.set(key, resolve));
    const stages = [PublishStage.assets, PublishStage.pages, PublishStage.site, PublishStage.front];
    const files = stages.flatMap((stage) =>
      Array.from({ length: 100 }, (_, index) => ({
        ...{ key: `${stage}-${String(index)}`, sha256: '', stage, body: new Uint8Array() },
      })),
    );
    const writing = new PublishWriteService(target).writeFiles(files.toReversed(), null);
    const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

    for (const stage of stages) {
      await settle();
      expect(answers.size).toBe(32);
      expect([...answers.keys()].every((key) => key.startsWith(`${stage}-`))).toBe(true);
      const [slowKey = ''] = answers.keys();
      while (answers.size > 1) {
        const [key = '', answer] = [...answers].find(([waiting]) => waiting !== slowKey) ?? [];
        answers.delete(key);
        answer?.();
        await settle();
      }
      // The last one of the stage: nothing of the next stage may have begun.
      expect([...answers.keys()]).toEqual([slowKey]);
      answers.get(slowKey)?.();
      answers.delete(slowKey);
    }

    expect((await writing).size).toBe(400);
  });

  it('begins no other write once one has failed', async () => {
    const target = new InMemoryPublishTarget();
    target.beforeCall = ({ key }): Promise<void> =>
      key === 'page-3' ? Promise.reject(new Error('Access denied.')) : Promise.resolve();
    const files = Array.from({ length: 100 }, (_, index) => ({
      ...{ key: `page-${String(index)}`, sha256: '', stage: PublishStage.pages },
      body: new Uint8Array(),
    }));

    await expect(new PublishWriteService(target).writeFiles(files, null)).rejects.toThrow(
      'could not write "page-3"',
    );
    expect(target.calls.length).toBeLessThan(50);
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

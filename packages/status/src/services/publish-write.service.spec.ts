import { describe, expect, it } from 'vitest';

import { PublishStage } from '../enums/publish-stage.enum.js';
import { InMemoryPublishTarget } from '../test-support/in-memory-publish-target.spec-support.js';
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
});

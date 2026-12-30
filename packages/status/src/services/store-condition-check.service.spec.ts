import type { IRandom } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import type { IPublishedFile } from '../interfaces/i-published-file.js';
import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '../test-support/in-memory-publish-target.spec-support.js';
import { StoreConditionCheckService } from './store-condition-check.service.js';

const random: IRandom = { nextFloat: () => 0.25 };
const address = 's3://status-page/public';

describe('StoreConditionCheckService (F50, task 1731)', () => {
  const service = new StoreConditionCheckService(random);

  it('accepts a store that keeps both conditions', async () => {
    expect(await service.check(new InMemoryPublishTarget(), address)).toBeNull();
  });

  it('refuses a store that ignores If-Match with StoreWithoutConditions', async () => {
    const target = new InMemoryPublishTarget();
    target.fault = PublishTargetFault.ignoreIfMatch;

    const diagnostic = await service.check(target, address);

    expect(diagnostic?.code).toBe('Status/StoreWithoutConditions');
    expect(diagnostic?.message).toContain(address);
    expect(diagnostic?.message).toContain('If-Match');
  });

  it('refuses a store that ignores create-only', async () => {
    const target = new InMemoryPublishTarget();
    target.fault = PublishTargetFault.ignoreCreateOnly;

    const diagnostic = await service.check(target, address);

    expect(diagnostic?.code).toBe('Status/StoreWithoutConditions');
    expect(diagnostic?.message).toContain('If-None-Match');
  });

  it('refuses a store that does not accept the tag its own read gave', async () => {
    const target = new InMemoryPublishTarget();
    const read = target.read.bind(target);
    target.read = async (key): Promise<IPublishedFile | null> => {
      const file = await read(key);
      return file === null ? null : { ...file, entityTag: `W/${file.entityTag}` };
    };

    const diagnostic = await service.check(target, address);

    expect(diagnostic?.code).toBe('Status/StoreWithoutConditions');
    expect(diagnostic?.message).toContain('just given');
  });

  it('leaves no probe file behind', async () => {
    for (const fault of [
      null,
      PublishTargetFault.ignoreIfMatch,
      PublishTargetFault.ignoreCreateOnly,
    ]) {
      const target = new InMemoryPublishTarget();
      target.fault = fault;

      await service.check(target, address);

      expect(target.calls.some(({ operation }) => operation === 'write')).toBe(true);
      expect(target.files.size).toBe(0);
    }
  });

  it('removes the probe file after a broken answer and rejects with the first cause', async () => {
    const target = new InMemoryPublishTarget();
    target.fault = PublishTargetFault.breakOff;

    await expect(service.check(target, address)).rejects.toThrow('during the write');
    expect(target.files.size).toBe(0);
  });

  it('rejects when the probe file cannot be deleted', async () => {
    const target = new InMemoryPublishTarget();
    target.delete = (): Promise<void> => Promise.reject(new Error('may not delete'));

    await expect(service.check(target, address)).rejects.toThrow('may not delete');
  });
});

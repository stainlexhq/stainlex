import { describe, expect, it } from 'vitest';

import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '../test-support/in-memory-publish-target.spec-support.js';
import { describePublishTargetContract } from '../test-support/publish-target-contract.spec-support.js';

const options = { contentType: 'text/plain', cacheControl: 'no-store' };
const body = new TextEncoder().encode('text');

describePublishTargetContract('in memory', () => {
  const target = new InMemoryPublishTarget();
  return Promise.resolve({
    openWriter: () => target.openWriter(),
    close: () => Promise.resolve(),
  });
});

describe('the faults of the in-memory publish target (F50, task 1731)', () => {
  it('refuses every call after the changes it lets through', async () => {
    const target = new InMemoryPublishTarget();
    target.fault = PublishTargetFault.refuseAll;
    target.changesBeforeFault = 1;

    await target.write('a.json', body, options);

    await expect(target.write('b.json', body, options)).rejects.toThrow(
      'refused to write "b.json"',
    );
    await expect(target.read('a.json')).rejects.toThrow('refused to read');
    expect([...target.files.keys()]).toEqual(['a.json']);
    expect((await target.openWriter().read('a.json'))?.text).toBe('text');
  });

  it('refuses changes only', async () => {
    const target = new InMemoryPublishTarget();
    target.fault = PublishTargetFault.refuseChanges;

    await expect(target.delete('a.json')).rejects.toThrow('refused to delete');
    expect(await target.list('')).toEqual([]);
  });

  it('makes the change and loses the answer when it breaks off', async () => {
    const target = new InMemoryPublishTarget();
    target.fault = PublishTargetFault.breakOff;

    await expect(target.write('a.json', body, options)).rejects.toThrow('connection broke');
    expect(target.files.get('a.json')).toMatchObject(options);
  });

  it('waits for beforeCall before a call takes effect', async () => {
    const target = new InMemoryPublishTarget();
    let release = (): void => undefined;
    target.beforeCall = (): Promise<void> =>
      new Promise((resolve) => {
        release = resolve;
      });

    const write = target.write('a.json', body, options);
    expect(target.files.size).toBe(0);
    release();
    await write;

    expect(target.files.size).toBe(1);
    expect(target.calls).toEqual([{ operation: 'write', key: 'a.json' }]);
  });
});

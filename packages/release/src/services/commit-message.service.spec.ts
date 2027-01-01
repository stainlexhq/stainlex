import { GitCommitReaderService } from '@stainlex/repo';
import type { ISdkMethodEntry, ISdkModelDiff } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { ConventionalCommitService } from './conventional-commit.service.js';
import { gitExecutable, SpawnProcessRunner } from './spawn-process-runner.spec-support.js';
import type { IBreakingChangeAcknowledgement } from '../interfaces/i-breaking-change-acknowledgement.js';
import { CommitMessageService } from './commit-message.service.js';

const emptyDiff: ISdkModelDiff = {
  addedMethods: [],
  removedMethods: [],
  changedMethods: [],
  changedDefaults: [],
};

const entry = (methodKey: string): ISdkMethodEntry => ({ methodKey, configKeyPath: null });

/**
 * `parseMessage` never reads a repository, but the service's constructor takes the git reader, so a
 * real one is built (cheap, no process runs) rather than a stub that would drift from its shape.
 */
const parser = new ConventionalCommitService(
  new GitCommitReaderService(new SpawnProcessRunner(), gitExecutable),
);

describe('CommitMessageService', () => {
  const service = new CommitMessageService();

  it('writes feat(api) with an added method listed', () => {
    const message = service.writeMessage(
      { ...emptyDiff, addedMethods: [entry('messages.create')] },
      [],
    );
    expect(message).toBe('feat(api): api update\n\nAdded methods:\n- messages.create');
  });

  it('writes fix(api)! and the footer for an acknowledged break on a fix base', () => {
    const message = service.writeMessage(
      {
        ...emptyDiff,
        changedMethods: [{ ...entry('messages.create'), changedFields: ['params', 'httpMethod'] }],
      },
      [{ symbol: 'typescript:Client.messages.create', reason: 'the field was never\nused' }],
    );
    expect(message).toBe(
      [
        'fix(api)!: api update',
        'Changed methods:\n- messages.create (httpMethod, params)',
        'BREAKING CHANGE: typescript:Client.messages.create: the field was never used',
      ].join('\n\n'),
    );
  });

  it('gives the default message for an empty diff', () => {
    expect(service.writeMessage(emptyDiff, [])).toBe('feat(api): api update');
  });

  it('marks a feat base breaking too, and lists a break with no reason bare', () => {
    const message = service.writeMessage({ ...emptyDiff, addedMethods: [entry('a.b')] }, [
      { symbol: 'go:Client.A', reason: null },
    ]);
    expect(message).toContain('feat(api)!: api update');
    expect(message.endsWith('BREAKING CHANGE: go:Client.A')).toBe(true);
  });

  it('lists every section in ordinal order whatever the input order', () => {
    const message = service.writeMessage(
      {
        addedMethods: [entry('b'), entry('a')],
        removedMethods: [entry('z')],
        changedMethods: [{ ...entry('m'), changedFields: ['y', 'x'] }],
        changedDefaults: [
          {
            subject: 'client',
            field: 'timeoutMs',
            baseValue: 1,
            headValue: 2,
            configKeyPath: null,
          },
        ],
      },
      [
        { symbol: 'typescript:B', reason: 'r' },
        { symbol: 'typescript:A', reason: 'r' },
      ],
    );
    expect(message).toBe(
      [
        'feat(api)!: api update',
        'Added methods:\n- a\n- b',
        'Removed methods:\n- z',
        'Changed methods:\n- m (x, y)',
        'Changed defaults:\n- client.timeoutMs: 1 to 2',
        'BREAKING CHANGE: typescript:A: r\nBREAKING CHANGE: typescript:B: r',
      ].join('\n\n'),
    );
  });

  it.each([
    [{ ...emptyDiff, addedMethods: [entry('a')] }, [], 'feat', false],
    [{ ...emptyDiff, removedMethods: [entry('a')] }, [], 'fix', false],
    [emptyDiff, [], 'feat', false],
    [
      { ...emptyDiff, removedMethods: [entry('a')] },
      [{ symbol: 'typescript:A', reason: 'why: because' }],
      'fix',
      true,
    ],
    [
      { ...emptyDiff, addedMethods: [entry('a')] },
      [{ symbol: 'python:A', reason: null }],
      'feat',
      true,
    ],
  ] satisfies Array<[ISdkModelDiff, IBreakingChangeAcknowledgement[], string, boolean]>)(
    'parses back with the intended type and breaking flag',
    (diff, breaks, type, isBreaking) => {
      const commit = parser.parseMessage(service.writeMessage(diff, breaks));
      expect(commit).toMatchObject({ type, scope: 'api', isBreaking, description: 'api update' });
    },
  );

  it('reads back every footer of several breaks', () => {
    const commit = parser.parseMessage(
      service.writeMessage(emptyDiff, [
        { symbol: 'typescript:B', reason: 'second' },
        { symbol: 'typescript:A', reason: 'first' },
      ]),
    );
    expect(commit?.footers).toEqual([
      { key: 'BREAKING CHANGE', value: 'typescript:A: first' },
      { key: 'BREAKING CHANGE', value: 'typescript:B: second' },
    ]);
  });

  it('reads the changed defaults back from the message, and leaves out a line a person has rewritten (D273)', () => {
    const change = { baseValue: 60_000, headValue: 30_000, configKeyPath: null };
    const message = service.writeMessage(
      {
        ...emptyDiff,
        changedDefaults: [
          { ...change, subject: 'client', field: 'timeoutMs' },
          {
            ...change,
            subject: 'accounts.create',
            field: 'maxRetries',
            baseValue: null,
            headValue: 4,
          },
        ],
      },
      [{ symbol: 'go:Client.A', reason: null }],
    );

    expect(parser.parseMessage(message)?.changedDefaults).toEqual([
      { name: 'accounts.create.maxRetries', from: 'none', to: '4' },
      { name: 'client.timeoutMs', from: '60000', to: '30000' },
    ]);
    const edited = message.replace('- client.timeoutMs: 60000 to 30000', '- a shorter timeout `x`');
    expect(parser.parseMessage(edited)?.changedDefaults).toHaveLength(1);
    expect(parser.parseMessage('fix(api): api update')).not.toHaveProperty('changedDefaults');
  });

  it('writes the same message twice', () => {
    const diff = { ...emptyDiff, addedMethods: [entry('a')] };
    expect(service.writeMessage(diff, [])).toBe(service.writeMessage(diff, []));
  });
});

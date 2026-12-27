import { describe, expect, it } from 'vitest';

import type { IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';
import { listExampleResponses, listSnippets } from '../../runtime/lib/snippets.js';
import { buildPetstoreSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const createPath = '(resource) pets > (method) create';
const petstore = buildPetstoreSdkJson();
const response = { status: 201, content: '{}', contentType: 'application/json' };
const sdk: IDocsSdkJson = {
  ...petstore,
  snippets: {
    ...petstore.snippets,
    'typescript.default': {
      [createPath]: { default: { content: 'a' }, 'custom:A cat': { content: 'b' } },
    },
    'python.default': {
      [createPath]: { default: { content: 'a' }, 'custom:default': { content: 'mine' } },
    },
  },
  snippetResponses: { http: { [createPath]: { default: [response], 'custom:A cat': [response] } } },
};

describe('listSnippets (M20 task 1549)', () => {
  it('gives curl, then PowerShell, on the HTTP page', () => {
    expect(listSnippets(sdk, 'http', createPath).map(({ label, fence }) => [label, fence])).toEqual(
      [
        ['curl', 'bash'],
        ['PowerShell', 'powershell'],
      ],
    );
  });

  it('gives the default snippet, then the custom ones by name', () => {
    expect(listSnippets(sdk, 'typescript', createPath)).toEqual([
      { label: 'Default', fence: 'typescript', content: 'a' },
      { label: 'A cat', fence: 'typescript', content: 'b' },
    ]);
  });

  it('shows a custom default in place of the generated one', () => {
    expect(listSnippets(sdk, 'python', createPath).map(({ content }) => content)).toEqual(['mine']);
  });

  it('gives nothing for a method the language has no snippet for', () => {
    expect(listSnippets(sdk, 'go', createPath)).toEqual([]);
  });
});

describe('listExampleResponses (M20 task 1549)', () => {
  it('names the custom responses and leaves the default one unnamed', () => {
    expect(listExampleResponses(sdk, createPath).map(({ label }) => label)).toEqual([
      undefined,
      'A cat',
    ]);
    expect(listExampleResponses(sdk, 'other')).toEqual([]);
  });
});

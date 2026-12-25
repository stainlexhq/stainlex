import type { ISdkJson } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { createSdkJsonModule } from '../sdk-json.module.js';
import { buildSdkJsonFixtureModel, createFixtureSnippetSources } from './sdk-json.spec-support.js';

/** The fixture's method with a hand-written snippet and two examples. */
const retrievePath = '(resource) accounts > (method) retrieve';

let sdkJson: ISdkJson;

beforeAll(async () => {
  const { sdkJsonService } = createSdkJsonModule();
  const model = await buildSdkJsonFixtureModel();
  sdkJson = sdkJsonService.build(model, createFixtureSnippetSources(), {});
});

describe('x-stainless-snippets and x-stainless-examples in SDKJSON (M8 task 721, F36 acceptance 4)', () => {
  it('keeps x-stainless-snippets text verbatim', () => {
    expect(sdkJson.snippets['typescript.default']?.[retrievePath]?.default).toEqual({
      content: "const account = await client.accounts.retrieve('acc_123');",
    });
    expect(sdkJson.snippets['python.default']?.[retrievePath]?.default.content).toContain(
      'client.accounts.retrieve(',
    );
  });

  it('adds a custom:<title> snippet and snippet response per example', () => {
    expect(sdkJson.snippets['typescript.default']?.[retrievePath]).toEqual({
      default: { content: "const account = await client.accounts.retrieve('acc_123');" },
      'custom:Fetch a known account': { content: "await client.accounts.retrieve('acc_known');" },
    });
    const python = sdkJson.snippets['python.default']?.[retrievePath];
    expect(Object.keys(python ?? {})).toEqual([
      'default',
      'custom:Fetch a known account',
      'custom:Example 2',
    ]);
    expect(python?.['custom:Example 2']).toEqual({
      content: "client.accounts.retrieve('acc_other')",
    });
    expect(sdkJson.snippetResponses.http).toEqual({
      [retrievePath]: {
        default: [],
        'custom:Fetch a known account': [
          {
            status: 200,
            content: '{\n  "id": "acc_known",\n  "name": "Known"\n}',
            contentType: 'application/json',
          },
        ],
      },
    });
  });
});

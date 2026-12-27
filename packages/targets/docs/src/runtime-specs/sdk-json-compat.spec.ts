import type { ISdkJson } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import type { IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';

/**
 * The runtime ships alone and so declares its own, narrower view of `sdk.json`. This spec holds it to
 * writer-kit's `ISdkJson`: if the type of the document changes under it, `tsc` fails on the assignment below.
 */
describe('IDocsSdkJson', () => {
  it('reads whatever the SDKJSON writer produces', () => {
    const readAsRuntimeDocument = (document: ISdkJson): IDocsSdkJson => document;
    expect(readAsRuntimeDocument).toBeTypeOf('function');
  });
});

import type { ISdkJson, ISdkJsonTypeDeclaration } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { writeNestedErrorApi } from '../../../../test/support/nested-error-api.mjs';
import { buildInlineSdkJson } from '../../test/fixture-sdk-json.js';

/** Builds the document of an API with one nested error body. */
function buildNested(methodCount: number, levelCount: number): Promise<ISdkJson> {
  const { specYaml, configYaml } = writeNestedErrorApi(methodCount, levelCount);
  return buildInlineSdkJson(specYaml, configYaml);
}

/** Counts the HTTP declarations. */
const countDeclarations = ({ decls }: ISdkJson): number => Object.keys(decls.http ?? {}).length;

describe('the growth of sdk.json (R76)', () => {
  it('grows in a straight line with the levels of an error schema', async () => {
    const [four, eight, twelve] = await Promise.all([4, 8, 12].map((it) => buildNested(5, it)));
    const counts = [four, eight, twelve].map((sdkJson) => sdkJson && countDeclarations(sdkJson));
    const [first = 0, second = 0, third = 0] = counts;
    expect(second).toBeGreaterThan(first);
    expect(third - second).toBe(second - first);
  });

  it('writes a shared error schema of eight levels in under 20 KB, whatever the number of methods', async () => {
    const [flat, nested] = await Promise.all([buildNested(50, 1), buildNested(50, 8)]);
    expect(JSON.stringify(nested).length - JSON.stringify(flat).length).toBeLessThan(20_000);
  });

  it('declares each schema once, and names it where it is used', async () => {
    const { decls } = await buildNested(1, 3);
    const http = decls.http as Record<string, ISdkJsonTypeDeclaration>;
    const paths = Object.keys(http).filter((path) => /^\(schema\) \S+$/.test(path));
    expect(paths).toEqual(['(schema) Level0', '(schema) Level1', '(schema) Level2']);
    const root = http['(error) /components/schemas/Level0'];
    expect(root).toMatchObject({ typeText: 'Level0', schemaPath: '(schema) Level0' });
    expect(root?.children).toEqual(http['(schema) Level0']?.children);
    expect(http['(schema) Level0 > (property) second']).toMatchObject({
      typeText: 'Level1',
      schemaPath: '(schema) Level1',
      children: http['(schema) Level1']?.children,
    });
  });
});

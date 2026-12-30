import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

/** A spec with two endpoints, so one method can be skipped beside one that is not. */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Cards, version: 1.0.0 }',
  'paths:',
  '  /cards:',
  '    get:',
  "      responses: { '204': { description: ok } }",
  '    post:',
  "      responses: { '204': { description: ok } }",
  '',
].join('\n');

/**
 * Builds the SDK model of a config with the given `settings` lines and the `create` method's
 * entries.
 *
 * @param settingsLines - the `settings` entries, each indented two spaces; none writes no section.
 * @param createLines - the `create` method's object-form entries, each indented ten spaces.
 * @returns the model and every finding.
 */
function buildWith(
  settingsLines: readonly string[],
  createLines: readonly string[] = [],
): Promise<IInlineBuild> {
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    ...(settingsLines.length === 0 ? [] : ['settings:', ...settingsLines]),
    'targets:',
    '  typescript: { package_name: acme }',
    'resources:',
    '  cards:',
    '    methods:',
    '      list: get /cards',
    '      create:',
    '        endpoint: post /cards',
    ...createLines,
    '',
  ].join('\n');
  return buildInlineSdkModel(specYaml, configYaml);
}

/** Reads each method of the `cards` resource as its name and its skip reason. */
function listSkipReasons(build: IInlineBuild): Array<Array<string | null>> {
  return (build.model.resources[0]?.methods ?? []).map(({ name, skipTestReason }) => [
    name,
    skipTestReason,
  ]);
}

/** Lists the findings of one code as `[severity, keyPath]`. */
function listFindings(build: IInlineBuild, code: string): Array<Array<string | undefined>> {
  return build.diagnostics
    .filter((diagnostic) => diagnostic.code === code)
    .map(({ severity, location }) => [severity, location.config?.keyPath]);
}

describe('the generated tests settings (F35, M2c task 121)', () => {
  it('by default no method is skipped and mock tests are on, with no finding', async () => {
    const build = await buildWith([]);

    expect(listSkipReasons(build)).toEqual([
      ['list', null],
      ['create', null],
    ]);
    expect(build.model.testSettings).toEqual({ isMockTestDisabled: false });
    expect(listFindings(build, 'Config/MockServerSubstituted')).toEqual([]);
  });

  it('skip_test_reason as a string is that method’s reason', async () => {
    const build = await buildWith([], ['        skip_test_reason: needs fixtures']);

    expect(listSkipReasons(build)).toEqual([
      ['list', null],
      ['create', 'needs fixtures'],
    ]);
  });

  it('a per-language map’s typescript entry is used', async () => {
    const build = await buildWith(
      [],
      [
        '        skip_test_reason:',
        '          python: python only',
        '          typescript: needs a TypeScript fixture',
        '          node: the node spelling',
      ],
    );

    expect(listSkipReasons(build)[1]).toEqual(['create', 'needs a TypeScript fixture']);
  });

  it('a per-language map’s node entry is used when it has no typescript entry', async () => {
    const build = await buildWith(
      [],
      ['        skip_test_reason:', '          go: go only', '          node: needs a fixture'],
    );

    expect(listSkipReasons(build)[1]).toEqual(['create', 'needs a fixture']);
  });

  it('a per-language map naming neither typescript nor node skips nothing here', async () => {
    const build = await buildWith(
      [],
      ['        skip_test_reason:', '          python: python only'],
    );

    expect(listSkipReasons(build)[1]).toEqual(['create', null]);
  });

  it('reads the Python reason from the string form, else the map’s python entry (M5a task 421)', async () => {
    const pythonReasons = async (createLines: string[]): Promise<Array<string | null>> =>
      (await buildWith([], createLines)).model.resources[0]?.methods.map(
        ({ pythonSkipTestReason }) => pythonSkipTestReason,
      ) ?? [];

    expect(await pythonReasons(['        skip_test_reason: needs fixtures'])).toEqual([
      null,
      'needs fixtures',
    ]);
    expect(
      await pythonReasons([
        '        skip_test_reason:',
        '          python: python only',
        '          typescript: TypeScript only',
      ]),
    ).toEqual([null, 'python only']);
    expect(
      await pythonReasons(['        skip_test_reason:', '          typescript: TypeScript only']),
    ).toEqual([null, null]);
  });

  it('reads the Go reason from the string form, else the map’s go entry', async () => {
    const goReason = async (createLines: string[]): Promise<string | null | undefined> =>
      (await buildWith([], createLines)).model.resources[0]?.methods[1]?.goSkipTestReason;

    expect(await goReason([])).toBeNull();
    expect(await goReason(['        skip_test_reason: needs fixtures'])).toBe('needs fixtures');
    expect(
      await goReason([
        '        skip_test_reason:',
        '          go: go only',
        '          node: node',
      ]),
    ).toBe('go only');
    expect(
      await goReason(['        skip_test_reason:', '          python: python only']),
    ).toBeNull();
  });

  it('reads the CLI reason from the string form, else the map’s cli entry', async () => {
    const cliReason = async (createLines: string[]): Promise<string | null | undefined> =>
      (await buildWith([], createLines)).model.resources[0]?.methods[1]?.cliSkipTestReason;

    expect(await cliReason(['        skip_test_reason: needs fixtures'])).toBe('needs fixtures');
    expect(
      await cliReason(['        skip_test_reason:', '          cli: cli only', '          go: go']),
    ).toBe('cli only');
    expect(await cliReason(['        skip_test_reason:', '          go: go only'])).toBeNull();
  });

  it('disable_mock_tests turns every mock test off', async () => {
    const build = await buildWith(['  disable_mock_tests: true']);

    expect(build.model.testSettings).toEqual({ isMockTestDisabled: true });
  });

  it('disable_tests raises Config/Deprecated (Note) and is read as disable_mock_tests', async () => {
    const build = await buildWith(['  disable_tests: true']);

    expect(build.model.testSettings).toEqual({ isMockTestDisabled: true });
    expect(listFindings(build, 'Config/Deprecated')).toEqual([
      [DiagnosticSeverity.note, 'settings.disable_tests'],
    ]);
  });

  it('mock_server steady raises Config/MockServerSubstituted (Note) at the key', async () => {
    const build = await buildWith(['  mock_server: steady']);

    expect(listFindings(build, 'Config/MockServerSubstituted')).toEqual([
      [DiagnosticSeverity.note, 'settings.mock_server'],
    ]);
    expect(build.model.testSettings).toEqual({ isMockTestDisabled: false });
  });
});

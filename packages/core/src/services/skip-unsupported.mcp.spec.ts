import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { createAcmeBuildRequest, stubTargetWrites } from './acme-model.spec-support.js';

/** The acme M0 fixture: one resource, one model, two methods. */
const acmeDirectory = fileURLToPath(new URL('../../../../test/fixtures/acme/m0', import.meta.url));

/** The refusals of the MCP server alone (F31, M9 task 760, R93), through the real composition root. */
describe('a refusal of the MCP server', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-mcp-refusal-'));
  let source: string;
  let counter = 0;

  beforeAll(() => {
    source = readFileSync(join(acmeDirectory, 'stainlex.yml'), 'utf8');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /** Stages the fixture with the config changed. */
  function stage(config: string): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, String(counter));
    cpSync(acmeDirectory, directory, { recursive: true });
    writeFileSync(join(directory, 'stainlex.yml'), config);
    return createAcmeBuildRequest(directory);
  }

  /** The fixture with an MCP server and one tool name on both methods. */
  const collidingConfig = (): string =>
    source
      .replace(
        /^( {2}typescript: ).*$/mu,
        '$1{ package_name: acme, options: { mcp_server: true } }',
      )
      .replace(
        /^( +)(retrieve|create): (\w+ \/\S+)$/gmu,
        '$1$2: { endpoint: "$3", mcp: { tool_name: account } }',
      );

  /** Reads the refusals and skips among the findings. */
  const listUnsupported = (diagnostics: readonly IDiagnostic[]): readonly IDiagnostic[] =>
    diagnostics.filter(({ code }) => code.startsWith('Unsupported/'));

  /** Runs a build with the write stage stubbed, and reads the model TypeScript would write. */
  async function buildStubbed(request: IBuildRequest): Promise<{
    inputs: ITargetBuildInputs;
    diagnostics: readonly IDiagnostic[];
    model: ISdkModel | undefined;
  }> {
    const buildTargets = stubTargetWrites();
    const { diagnostics, skippedMembers } = await core.build(request);
    const inputs = buildTargets.mock.calls[0]?.[0];
    if (inputs === undefined) {
      throw new Error('the build did not reach the write stage');
    }
    expect(skippedMembers).toEqual([]);
    const model = inputs.targetModels.find(({ target }) => target === 'typescript')?.model;
    return { inputs, diagnostics, model };
  }

  /** The fixture with the given `options` for TypeScript. */
  const withOptions = (options: string): string =>
    source.replace(
      /^( {2}typescript: ).*$/mu,
      `$1{ package_name: acme, publish: { npm: true }, options: ${options} }`,
    );

  /** The fixture whose credential no variable can fill. */
  const unfillableConfig = (): string =>
    withOptions('{ mcp_server: true }').replace(/ read_env: \w+,/u, '');

  /** Reads the code, the severity and the message of a finding. */
  const toSummary = ({ code, severity, message }: IDiagnostic): readonly string[] => [
    code,
    severity,
    message,
  ];

  const collisionWarning =
    'Left `accounts.create` out of the MCP server of the typescript SDK: another method already has its tool name (`account`). `accounts.retrieve` has that name too: set `mcp: { tool_name: <another name> }` on one of the two. The SDK still has it. To leave it out on purpose, set `mcp: false` on the method (`stainlex lint --fix` does it).';

  it('warns of two tools with one name in lint, which can set mcp: false', async () => {
    const { diagnostics } = await core.lint(stage(collidingConfig()));

    expect(listUnsupported(diagnostics)).toEqual([
      expect.objectContaining({
        code: 'Unsupported/Skipped',
        severity: DiagnosticSeverity.warning,
        message: collisionWarning,
        detail:
          'Owner: F31 (phase 3). Reason: method accounts.create: its tool name account is also the tool name of accounts.retrieve.',
        patch: {
          operations: [
            { kind: 'expand', keyPath: 'resources.accounts.methods.create', value: 'endpoint' },
            { kind: 'set', keyPath: 'resources.accounts.methods.create.mcp', value: false },
          ],
        },
      }),
    ]);
  });

  // A problem of the MCP server never stops the SDK (R93).
  describe.each([false, true])('with --skip-unsupported %s', (isSkippingUnsupported) => {
    it('leaves the second tool of a name out of the server, and no method out of the SDK', async () => {
      const { inputs, diagnostics, model } = await buildStubbed({
        ...stage(collidingConfig()),
        isSkippingUnsupported,
      });
      const toState = ({ name, mcp, excludedTargets }: IMethodModel): string =>
        `${name}: ${String(mcp.isExposed)}, excluded from [${excludedTargets.join()}]`;

      expect(inputs.blockedTargets).toEqual([]);
      expect(model?.resources[0]?.methods.map(toState)).toEqual([
        'retrieve: true, excluded from []',
        'create: false, excluded from []',
      ]);
      expect(listUnsupported(diagnostics).map(toSummary)).toEqual([
        ['Unsupported/Skipped', 'warning', collisionWarning],
      ]);
    });

    it('leaves the server out for a credential without a variable, and says what to add', async () => {
      const { inputs, diagnostics, model } = await buildStubbed({
        ...stage(unfillableConfig()),
        isSkippingUnsupported,
      });

      expect(inputs.blockedTargets).toEqual([]);
      expect(model?.typescriptTarget?.mcpServer).toBeNull();
      expect(model?.targetPackages.map(({ directory }) => directory)).toEqual(['.']);
      expect(listUnsupported(diagnostics).map(toSummary)).toEqual([
        [
          'Unsupported/Skipped',
          'warning',
          expect.stringMatching(
            /^Left the MCP server out of the typescript SDK, which is written: no environment variable can fill a credential \(`(\w+)`\)\. Add `read_env: ACME_\w+` to `client_settings\.opts\.\1`\. `build --integrate` removes the files of an earlier one from the SDK's branches\.$/u,
          ),
        ],
      ]);
    });

    it('leaves out only the Docker image when its name is no name', async () => {
      const { inputs, diagnostics, model } = await buildStubbed({
        ...stage(withOptions('{ mcp_server: { publish: { docker: "Acme/MCP:1" } } }')),
        isSkippingUnsupported,
      });

      expect(inputs.blockedTargets).toEqual([]);
      expect(model?.typescriptTarget?.mcpServer).toMatchObject({ docker: null });
      expect(model?.targetPackages.map(({ directory }) => directory)).toEqual([
        '.',
        'packages/mcp-server',
      ]);
      expect(listUnsupported(diagnostics).map(toSummary)).toEqual([
        [
          'Unsupported/Skipped',
          'warning',
          "Left the Docker image out of the MCP server of the typescript SDK, which is written: its Docker image has no name that a registry takes. Set `image_name: <owner>/<name>` below `targets.typescript.options.mcp_server.publish.docker`, in small letters and without a tag, and there `registry` when it is not docker.io. `build --integrate` removes the files of an earlier one from the SDK's branches.",
        ],
      ]);
    });
  });

  it('leaves out only the Docker image when its release environment differs from npm (R94)', async () => {
    const config = withOptions(
      '{ mcp_server: { publish: { docker: { image_name: acme/mcp, release_environment: docker } } } }',
    ).replace('publish: { npm: true }', 'publish: { npm: { release_environment: npm } }');
    const { inputs, diagnostics, model } = await buildStubbed(stage(config));

    expect(inputs.blockedTargets).toEqual([]);
    expect(model?.typescriptTarget?.mcpServer).toMatchObject({ docker: null });
    expect(model?.targetPackages).toHaveLength(2);
    expect(listUnsupported(diagnostics).map(toSummary)).toEqual([
      [
        'Unsupported/Skipped',
        'warning',
        expect.stringMatching(
          /^Left the Docker image out of the MCP server of the typescript SDK, .*`docker`.*`npm`.*`codeflow\.release_environment`/u,
        ),
      ],
    ]);
  });

  it('locates the Warning at the key to correct', async () => {
    const { diagnostics } = await core.lint(stage(unfillableConfig()));
    const [warning] = listUnsupported(diagnostics);
    const line = unfillableConfig()
      .split('\n')
      .findIndex((text) => /^\s+opts:/u.test(text));

    expect(warning?.location.config?.line).toBeGreaterThan(line);
  });
});

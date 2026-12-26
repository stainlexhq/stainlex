import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IDiagnostic } from '@stainlex/diagnostics';
import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { createAcmeBuildRequest, stubTargetWrites } from './acme-model.spec-support.js';

/** The acme M0 fixture: one resource, one model, two methods. */
const acmeDirectory = fileURLToPath(new URL('../../../../test/fixtures/acme/m0', import.meta.url));

/** The two refusals of the MCP server alone (F31, M9 task 760), through the real composition root. */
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

  it('names both methods and offers a tool name, mcp: false and the flag', async () => {
    const { diagnostics } = await core.lint(stage(collidingConfig()));

    expect(listUnsupported(diagnostics)).toEqual([
      expect.objectContaining({
        code: 'Unsupported/NotYetWritten',
        message:
          'The MCP server of the typescript SDK cannot include `accounts.create`: another method already has its tool name (`account`). `accounts.retrieve` has that name too: set `mcp: { tool_name: <another name> }` on one of the two. To leave it out of the server only, set `mcp: false` on the method, or build with `--skip-unsupported`.',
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

  it('skips the method from MCP only with --skip-unsupported', async () => {
    const { inputs, diagnostics, model } = await buildStubbed({
      ...stage(collidingConfig()),
      isSkippingUnsupported: true,
    });
    const toState = ({ name, mcp, excludedTargets }: IMethodModel): string =>
      `${name}: ${String(mcp.isExposed)}, excluded from [${excludedTargets.join()}]`;

    expect(inputs.blockedTargets).toEqual([]);
    expect(model?.resources[0]?.methods.map(toState)).toEqual([
      'retrieve: true, excluded from []',
      'create: false, excluded from []',
    ]);
    expect(listUnsupported(diagnostics).map(({ code, message }) => [code, message])).toEqual([
      [
        'Unsupported/Skipped',
        'Left `accounts.create` out of the MCP server of the typescript SDK: another method already has its tool name (`account`). The SDK still has it. To do this on purpose, set `mcp: false` on the method (`stainlex lint --fix` does it).',
      ],
    ]);
  });

  it('blocks on a credential without a variable, with the flag too, and says what to add', async () => {
    const config = source
      .replace(
        /^( {2}typescript: ).*$/mu,
        '$1{ package_name: acme, options: { mcp_server: true } }',
      )
      .replace(/ read_env: \w+,/u, '');
    const { inputs, diagnostics } = await buildStubbed({
      ...stage(config),
      isSkippingUnsupported: true,
    });

    expect(inputs.blockedTargets).toEqual(['typescript']);
    expect(listUnsupported(diagnostics).map(({ message }) => message)).toEqual([
      expect.stringMatching(
        /^The MCP server of the typescript SDK cannot be built: no environment variable can fill a credential \(`(\w+)`\)\. Add `read_env: ACME_\w+` to `client_settings\.opts\.\1`\.$/u,
      ),
    ]);
  });
});

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { type ISdkModel, mcpServerPackageDirectory, ModelNamingService } from '@stainlex/sdk-model';
import { createWriterKitModule } from '@stainlex/writer-kit';
import { expect, vi } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { createTargetBuildWiring, createTargetModules } from '../target-build.wiring.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { TargetCheckService } from './target-check.service.js';

/**
 * Writes the TypeScript SDK, with its MCP server when the model has one, through the real target wiring. Nothing is
 * compiled: `test/e2e/mcp-build-check` checks the same fixtures.
 *
 * @param inputs - a build's inputs, whose enabled targets are replaced by the TypeScript target.
 * @param sdkPath - where the SDK is written.
 */
export async function writeTypeScriptSdk(
  inputs: ITargetBuildInputs,
  sdkPath: string,
): Promise<void> {
  const check = vi
    .spyOn(TargetCheckService.prototype, 'check')
    .mockResolvedValue({ outcome: TargetCheckOutcome.passed, uncheckedReason: null });
  try {
    const { writers, snippetSources } = createTargetModules(new ModelNamingService());
    const { targetBuildService } = createTargetBuildWiring(
      writers,
      createWriterKitModule(writers, { nextFloat: () => 0.5 }),
      {
        generatorVersion: '0.0.0-test',
        specPointerService: new SpecPointerService(),
        checkEnvironmentListener: silentCheckEnvironmentListener,
        clock: { now: () => new Date(0) },
        snippetSources,
      },
      new ChildProcessService(new EnvService(), 1_000),
    );
    const outcome = await targetBuildService.buildTargets(
      {
        ...inputs,
        enabledTargets: ['typescript'],
        targetOutputPaths: [{ target: 'typescript', outputPath: sdkPath }],
      },
      new DiagnosticCollector(diagnosticCatalogue),
    );
    expect(outcome).toMatchObject({ failedTargets: [], error: null });
  } finally {
    check.mockRestore();
  }
}

/** Takes the MCP server out of a model: its options, and its package, which the release files are written for. */
function dropMcpServer(model: ISdkModel): ISdkModel {
  const { typescriptTarget, targetPackages } = model;
  return {
    ...model,
    typescriptTarget: typescriptTarget === null ? null : { ...typescriptTarget, mcpServer: null },
    targetPackages: targetPackages.filter(
      ({ directory }) => directory !== mcpServerPackageDirectory,
    ),
  };
}

/**
 * Takes the MCP server out of a build, as a config without `mcp_server` gives it.
 *
 * @param inputs - a build's inputs.
 * @returns the inputs, the same in everything else.
 */
export function withoutMcpServer(inputs: ITargetBuildInputs): ITargetBuildInputs {
  return {
    ...inputs,
    model: dropMcpServer(inputs.model),
    targetModels: inputs.targetModels.map((targetModel) => ({
      ...targetModel,
      model: dropMcpServer(targetModel.model),
    })),
  };
}

/**
 * Lists the lines of one text that another does not have, a repeated line as often as it is missing.
 *
 * @param text - the text whose lines are listed.
 * @param other - the text they are looked up in.
 */
function listLinesMissingFrom(text: string, other: string): string[] {
  const left = other.split('\n');
  return text.split('\n').filter((line) => {
    const index = left.indexOf(line);
    if (index !== -1) {
      left.splice(index, 1);
    }
    return index === -1;
  });
}

/**
 * Describes what changed in a file: the lines that went, then the lines that came.
 *
 * @param path - the file's path in the SDK.
 * @param before - its text without the MCP server; empty when the file is new.
 * @param after - its text with the MCP server; empty when the file is gone.
 * @returns the path and the lines, with LF line ends.
 */
export function describeFileChange(path: string, before: string, after: string): string {
  return [
    `=== ${path}`,
    ...listLinesMissingFrom(before, after).map((line) => `- ${line}`),
    ...listLinesMissingFrom(after, before).map((line) => `+ ${line}`),
    '',
  ].join('\n');
}

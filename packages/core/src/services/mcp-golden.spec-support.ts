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

/** One line of two compared texts: in both (` `), only in the old one (`-`) or only in the new one (`+`). */
interface IComparedLine {
  readonly mark: ' ' | '-' | '+';
  readonly line: string;
}

/**
 * Counts the lines that two texts share in order, from every pair of positions to their ends.
 *
 * @param oldLines - the lines of one text.
 * @param newLines - the lines of the other.
 * @returns the count by a line's index in each; 0 past the end.
 */
function countSharedLines(
  oldLines: readonly string[],
  newLines: readonly string[],
): (oldIndex: number, newIndex: number) => number {
  const counts = new Map<string, number>();
  const read = (oldIndex: number, newIndex: number): number =>
    counts.get(`${oldIndex}:${newIndex}`) ?? 0;
  for (const oldIndex of [...oldLines.keys()].reverse()) {
    for (const newIndex of [...newLines.keys()].reverse()) {
      const count =
        oldLines[oldIndex] === newLines[newIndex]
          ? read(oldIndex + 1, newIndex + 1) + 1
          : Math.max(read(oldIndex + 1, newIndex), read(oldIndex, newIndex + 1));
      counts.set(`${oldIndex}:${newIndex}`, count);
    }
  }
  return read;
}

/** Chooses what becomes of the next old and the next new line; a text that has ended has no line. */
function chooseMark(
  oldLine: string | undefined,
  newLine: string | undefined,
  isRemovalBetter: boolean,
): IComparedLine['mark'] {
  if (oldLine === undefined) {
    return '+';
  }
  if (oldLine === newLine) {
    return ' ';
  }
  return isRemovalBetter ? '-' : '+';
}

/** Compares two texts line by line, in order. */
function compareLines(before: string, after: string): readonly IComparedLine[] {
  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  const readShared = countSharedLines(oldLines, newLines);
  const compared: IComparedLine[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < oldLines.length || newIndex < newLines.length) {
    const oldLine = oldLines[oldIndex];
    const newLine = newLines[newIndex];
    const isRemovalBetter =
      readShared(oldIndex + 1, newIndex) >= readShared(oldIndex, newIndex + 1);
    const mark = chooseMark(oldLine, newLine, isRemovalBetter);
    compared.push({ mark, line: (mark === '+' ? newLine : oldLine) ?? '' });
    oldIndex += mark === '+' ? 0 : 1;
    newIndex += mark === '-' ? 0 : 1;
  }
  return compared;
}

/**
 * Describes what changed in a file: the lines that went and came, in order, each group under the last kept line before it
 * that is not blank. So a line that only moved is a change too.
 *
 * @param path - the file's path in the SDK.
 * @param before - its text without the MCP server; empty when the file is new.
 * @param after - its text with the MCP server; empty when the file is gone.
 * @returns the path and the lines, with LF line ends.
 */
export function describeFileChange(path: string, before: string, after: string): string {
  const description = [`=== ${path}`];
  let place = '@ at the start';
  let isInGroup = false;
  for (const { mark, line } of compareLines(before, after)) {
    if (mark === ' ') {
      place = line.trim() === '' ? place : `@ after: ${line}`;
      isInGroup = false;
      continue;
    }
    description.push(...(isInGroup ? [] : [place]), `${mark} ${line}`);
    isInGroup = true;
  }
  return `${description.join('\n')}\n`;
}

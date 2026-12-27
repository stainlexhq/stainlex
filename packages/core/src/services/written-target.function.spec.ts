import {
  type IPreparedOutput,
  type IProjectCheck,
  type ITargetCheckCommand,
  TargetCheckStep,
  TargetReleaseState,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ISelectedTarget } from '../interfaces/i-selected-target.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { toWrittenTarget } from './written-target.function.js';

const model = await buildAcmeSdkModel();
const goTest = {
  step: TargetCheckStep.test,
  command: 'go',
  toolchain: ToolchainKind.go,
  args: ['test', './...'],
};
const listGoTest = (): readonly ITargetCheckCommand[] => [goTest];
const listNothing = (): readonly ITargetCheckCommand[] => [];
const projectCheck: IProjectCheck = {
  check: () => Promise.resolve({ findings: [], uncheckedReason: null }),
};
const prepared: IPreparedOutput = {
  outputPath: '/out/stub',
  rootPath: '/out/stub',
  temporaryPath: '/out/.stub',
  backupPath: '/out/.stub-backup',
  files: [],
  ownedPaths: null,
  scriptOutputs: [],
  keptScaffolds: [],
  halfWrittenScaffoldPaths: [],
};
const passed = { outcome: TargetCheckOutcome.passed, uncheckedReason: null };

/** The request, with `--skip-tests`, of a target whose writer declares checks of one kind or the other. */
const buildRequest = (
  checks: Pick<ISelectedTarget['writer'], 'resolveCheckCommands' | 'projectCheck'>,
): ITargetCheckRequest => ({
  selectedTarget: {
    writer: {
      target: 'stub',
      releaseState: TargetReleaseState.shipped,
      ownedPaths: null,
      isSdkJsonNeeded: () => false,
      inspect: () => ({ shapes: [], warnings: [] }),
      write: () => Promise.resolve([]),
      ...checks,
    },
    outputPath: '/out/stub',
    artefactsModule: null,
    registryPublishers: [],
  },
  model,
  sdkPath: '/out/.stub',
  mockSpecPath: null,
  readmeContent: null,
  isTestStepSkipped: true,
  isOffline: false,
  resolveDependencyOutputPath: () => '',
});

describe('toWrittenTarget', () => {
  it.each([
    ['check commands', { resolveCheckCommands: listGoTest }, true],
    ['a check of its own', { resolveCheckCommands: listNothing, projectCheck }, undefined],
    ['no check', { resolveCheckCommands: listNothing }, undefined],
  ])('says --skip-tests skipped the tests of a target with %s: %s', (_, checks, expected) => {
    expect(toWrittenTarget(buildRequest(checks), prepared, passed).areTestsSkipped).toBe(expected);
  });

  it('carries what a check of its own looked at', () => {
    const checkedSummary = 'the stub was read';
    const request = buildRequest({ resolveCheckCommands: listNothing, projectCheck });

    expect(toWrittenTarget(request, prepared, { ...passed, checkedSummary })).toMatchObject({
      checkedSummary,
    });
    expect(toWrittenTarget(request, prepared, passed)).not.toHaveProperty('checkedSummary');
  });
});

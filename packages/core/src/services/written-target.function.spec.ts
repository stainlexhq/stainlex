import {
  type IPreparedOutput,
  type IProjectCheck,
  TargetCheckStep,
  TargetReleaseState,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ISelectedTarget } from '../interfaces/i-selected-target.js';
import { toWrittenTarget } from './written-target.function.js';

const goTest = {
  step: TargetCheckStep.test,
  command: 'go',
  toolchain: ToolchainKind.go,
  args: ['test', './...'],
};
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

/** A selected target whose writer declares checks of one kind or the other. */
const selectTarget = (
  checks: Pick<ISelectedTarget['writer'], 'checkCommands' | 'projectCheck'>,
): ISelectedTarget => ({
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
});

describe('toWrittenTarget', () => {
  it.each([
    ['check commands', { checkCommands: [goTest] }, true],
    ['a check of its own', { checkCommands: [], projectCheck }, undefined],
    ['no check', { checkCommands: [] }, undefined],
  ])('says --skip-tests skipped the tests of a target with %s: %s', (_, checks, expected) => {
    expect(toWrittenTarget(selectTarget(checks), prepared, passed, true).areTestsSkipped).toBe(
      expected,
    );
  });

  it('carries what a check of its own looked at', () => {
    const checkedSummary = 'the stub was read';
    const target = selectTarget({ checkCommands: [], projectCheck });

    expect(toWrittenTarget(target, prepared, { ...passed, checkedSummary }, true)).toMatchObject({
      checkedSummary,
    });
    expect(toWrittenTarget(target, prepared, passed, true)).not.toHaveProperty('checkedSummary');
  });
});

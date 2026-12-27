import { TargetCheckStep, ToolchainKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { toCheckStepDiagnostic } from './check-step-diagnostic.function.js';

const request = {
  target: 'go',
  step: TargetCheckStep.lint,
  workingDirectory: '.',
  environment: {},
};
const goBuild = { command: 'go', toolchain: ToolchainKind.go, args: ['build', './...'] };

describe('toCheckStepDiagnostic', () => {
  it.each([
    [true, 'x.go:3:2: module lookup disabled by GOPROXY=off', 'Toolchain/EnvironmentUnavailable'],
    [
      true,
      'go: go.mod requires go >= 1.99 (running go 1.27.3; GOTOOLCHAIN=local)',
      'Toolchain/EnvironmentUnavailable',
    ],
    [true, 'x.go:3:2: undefined: Foo', 'LinterCommandError'],
    [false, 'x.go:3:2: module lookup disabled by GOPROXY=off', 'LinterCommandError'],
  ])('offline %s, "%s": %s', (isOffline, outputExcerpt, code) => {
    const outcome = { succeeded: false, summary: 'exit code 1', outputExcerpt };

    expect(toCheckStepDiagnostic(request, goBuild, outcome, isOffline)).toMatchObject({
      code,
      target: 'go',
    });
  });

  it('says to build both when a target it is built on is from an earlier run', () => {
    const outcome = {
      succeeded: false,
      summary: 'exit code 1',
      outputExcerpt: 'x.go:3:2: undefined: Foo',
    };
    const cliRequest = { ...request, target: 'cli', earlierDependencies: ['go'] };

    expect(toCheckStepDiagnostic(cliRequest, goBuild, outcome, false).fix).toBe(
      'The cli target was checked against the go target of an earlier run, which may not fit it. Build both: --target go --target cli.',
    );
    expect(toCheckStepDiagnostic(request, goBuild, outcome, false).fix).toBeNull();
  });
});

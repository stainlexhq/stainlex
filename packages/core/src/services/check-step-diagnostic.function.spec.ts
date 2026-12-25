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
});

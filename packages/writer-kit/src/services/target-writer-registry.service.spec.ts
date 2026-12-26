import { DomainException } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { DuplicateTargetWriterException } from '../exceptions/duplicate-target-writer.exception.js';
import { TargetCheckStep } from '../enums/target-check-step.enum.js';
import { TargetReleaseState } from '../enums/target-release-state.enum.js';
import { ToolchainKind } from '../enums/toolchain-kind.enum.js';
import type { ISdkTargetWriter } from '../ports/sdk-target-writer.port.js';
import { createStubLanguageProfile } from './language-profile.spec-support.js';
import { TargetWriterRegistryService } from './target-writer-registry.service.js';

const typescriptWriter: ISdkTargetWriter = {
  target: 'typescript',
  releaseState: TargetReleaseState.shipped,
  reservedTypeNames: ['Array', 'Record'],
  resolveCheckCommands: () => [
    {
      step: TargetCheckStep.lint,
      command: 'tsc',
      toolchain: ToolchainKind.nodePackage,
      args: ['--noEmit'],
    },
    { step: TargetCheckStep.test, command: 'jest', toolchain: ToolchainKind.nodePackage, args: [] },
  ],
  readmeCheckCommand: null,
  snippetCheckCommand: null,
  buildSnippetCheckFiles: () => [],
  ownedPaths: null,
  isSdkJsonNeeded: () => false,
  // The registry never reads the profile: it only holds the writer.
  languageProfile: createStubLanguageProfile('typescript'),
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([]),
  buildCheckConfigFiles: () => [],
};

/** Runs a function expected to throw and returns what it threw. */
function captureFailure(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('TargetWriterRegistryService', () => {
  const registry = new TargetWriterRegistryService([typescriptWriter]);

  it("find('typescript') returns the writer; find('kotlin') returns null", () => {
    expect(registry.find('typescript')).toBe(typescriptWriter);
    expect(registry.find('kotlin')).toBeNull();
  });

  it("exposes the registered writer's check commands", () => {
    expect(registry.find('typescript')?.resolveCheckCommands({} as ISdkModel)).toEqual([
      {
        step: TargetCheckStep.lint,
        command: 'tsc',
        toolchain: ToolchainKind.nodePackage,
        args: ['--noEmit'],
      },
      {
        step: TargetCheckStep.test,
        command: 'jest',
        toolchain: ToolchainKind.nodePackage,
        args: [],
      },
    ]);
  });

  it('refuses two writers for one target, as an internal fault rather than a domain exception', () => {
    const construct = (): TargetWriterRegistryService =>
      new TargetWriterRegistryService([typescriptWriter, { ...typescriptWriter }]);

    expect(construct).toThrow(DuplicateTargetWriterException);
    expect(construct).toThrow("'typescript'");
    expect(captureFailure(construct)).not.toBeInstanceOf(DomainException);
  });
});

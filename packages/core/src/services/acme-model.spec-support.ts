import { fileURLToPath } from 'node:url';

import { FailOnThreshold } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import { type MockInstance, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { TargetBuildService } from './target-build.service.js';

/** The acme M0 fixture: a workspace, a config and a spec that build. */
const acmeDirectory = fileURLToPath(new URL('../../../../test/fixtures/acme/m0/', import.meta.url));

/**
 * A build of the acme M0 fixture, with the test step skipped.
 *
 * @param startDirectory - where the build starts; the fixture itself by default.
 * @returns the request.
 */
export function createAcmeBuildRequest(startDirectory: string = acmeDirectory): IBuildRequest {
  return {
    startDirectory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.error,
    isTestStepSkipped: true,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
  };
}

/**
 * Stubs the write-targets stage, so a build runs every stage before it and writes nothing.
 *
 * @returns the spy, whose calls hold the SDK model the stage was given. The caller restores it.
 */
export function stubTargetWrites(): MockInstance<TargetBuildService['buildTargets']> {
  return vi
    .spyOn(TargetBuildService.prototype, 'buildTargets')
    .mockResolvedValue({ writtenTargets: [], failedTargets: [], error: null });
}

/**
 * Runs a build of the acme M0 fixture through the real composition root up to its write stage,
 * writing nothing.
 *
 * @param startDirectory - a changed copy of the fixture to build instead.
 * @returns the inputs the write stage was given: the SDK model, the config, the spec and the
 *   targets.
 */
export async function buildAcmeTargetInputs(
  startDirectory: string = acmeDirectory,
): Promise<ITargetBuildInputs> {
  const buildTargets = stubTargetWrites();
  try {
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
    await core.build(createAcmeBuildRequest(startDirectory));
    const inputs = buildTargets.mock.calls[0]?.[0];
    if (inputs === undefined) {
      throw new Error('the acme M0 fixture did not reach the write stage');
    }
    return inputs;
  } finally {
    buildTargets.mockRestore();
  }
}

/**
 * Builds the SDK model of the acme M0 fixture through the real composition root, writing nothing.
 *
 * @returns the model the write stage was given.
 */
export async function buildAcmeSdkModel(): Promise<ISdkModel> {
  return (await buildAcmeTargetInputs()).model;
}

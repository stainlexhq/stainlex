import { describe, expect, it } from 'vitest';

import { TargetReleaseState } from '../enums/target-release-state.enum.js';
import type { ISdkTargetWriter } from '../ports/sdk-target-writer.port.js';
import type { ITargetWriter } from '../ports/target-writer.port.js';
import { createStubLanguageProfile } from '../services/language-profile.spec-support.js';
import { isSdkTargetWriter } from './sdk-target-writer-guard.constant.js';

/** A target with no language profile, as M20's docs and OpenAPI targets are. */
const profileLessWriter: ITargetWriter = {
  target: 'docs',
  releaseState: TargetReleaseState.preview,
  resolveCheckCommands: () => [],
  ownedPaths: ['src/content/docs/'],
  isSdkJsonNeeded: () => true,
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([]),
};

/** A language SDK target: the base members plus the language ones. */
const sdkWriter: ISdkTargetWriter = {
  ...profileLessWriter,
  target: 'acme',
  ownedPaths: null,
  isSdkJsonNeeded: () => false,
  languageProfile: createStubLanguageProfile('acme'),
  reservedTypeNames: [],
  readmeCheckCommand: null,
  snippetCheckCommand: null,
  buildSnippetCheckFiles: () => [],
  buildCheckConfigFiles: () => [],
};

describe('isSdkTargetWriter', () => {
  it('narrows a writer without a language profile', () => {
    const writers: readonly ITargetWriter[] = [profileLessWriter, sdkWriter];

    expect(writers.filter(isSdkTargetWriter).map(({ target }) => target)).toEqual(['acme']);
    expect(isSdkTargetWriter(profileLessWriter)).toBe(false);
    expect(isSdkTargetWriter(sdkWriter)).toBe(true);
  });
});

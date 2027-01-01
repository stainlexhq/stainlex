import { describe, expect, expectTypeOf, it } from 'vitest';

import * as releaseModule from './index.js';
import {
  VersionBump,
  VersioningStrategy,
  type IConventionalCommit,
  type ISemanticVersion,
  type IVersionRules,
} from './index.js';

describe('@stainlex/release', () => {
  it('exports the enums, the exception and the services at runtime', () => {
    expect(Object.keys(releaseModule).sort()).toEqual([
      'ChangelogWriterService',
      'CliBumpObstacle',
      'CliDependencyBumpService',
      'CommitMessageService',
      'ConventionalCommitService',
      'DockerRegistryPublisher',
      'ExtraFilesUpdaterService',
      'GoModuleFilesService',
      'GoModuleUpgradeService',
      'GoRegistryPublisher',
      'GoreleaserRegistryPublisher',
      'ImplicitVersionFilesService',
      'JsrRegistryPublisher',
      'MaturityLadderService',
      'MaturityRung',
      'NpmRegistryPublisher',
      'PypiRegistryPublisher',
      'ReleaseBreakDetectionService',
      'ReleaseConfigService',
      'ReleaseDoctorEnvironmentConflictException',
      'ReleaseDoctorService',
      'ReleaseFileInvalidException',
      'ReleaseJsonService',
      'ReleaseManifestService',
      'ReleasePublicationInvalidException',
      'ReleasePublicationService',
      'ReleasePullRequestService',
      'ReleaseTagMovedException',
      'ReleaseTitleService',
      'VersionBump',
      'VersionInvalidException',
      'VersionRulesService',
      'VersioningStrategy',
      'breakingChangesHeading',
      'changelogFileName',
      'defaultReleaseFileFormat',
      'goModulePath',
      'goSumPath',
      'observedChangelogCommitTypes',
      'observedChangelogSections',
      'pythonProjectManifestPath',
      'releaseBranchChangesInfix',
      'releaseBranchPrefix',
      'releaseCliGuideUrl',
      'releaseConfigFileName',
      'releaseManifestFileName',
      'releaseSourceBranch',
      'releaseTagPrefix',
      'rootPackagePath',
    ]);
  });

  it('exports the commit, rules and version shapes as types', () => {
    expectTypeOf<IConventionalCommit['footers'][number]['key']>().toEqualTypeOf<string>();
    expectTypeOf<IVersionRules['versioning']>().toEqualTypeOf<VersioningStrategy>();
    expectTypeOf<ISemanticVersion['preRelease']>().toEqualTypeOf<string | null>();
    expect(VersionBump.major).toBe('major');
    expect(VersioningStrategy.prerelease).toBe('prerelease');
  });
});

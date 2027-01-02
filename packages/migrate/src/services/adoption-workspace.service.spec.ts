import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  ExtraFilesUpdaterService,
  ImplicitVersionFilesService,
  ReleaseConfigService,
  ReleaseFileInvalidException,
  ReleaseJsonService,
  ReleaseManifestService,
} from '@stainlex/release';
import { GitRepositoryService } from '@stainlex/repo';
import { YamlSourceService } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IStainlessRepository } from '../../../../test/support/interfaces/i-stainless-repository.js';
import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import { AdoptionRecordMissingException } from '../exceptions/adoption-record-missing.exception.js';
import { AdoptionWorkspaceUnavailableException } from '../exceptions/adoption-workspace-unavailable.exception.js';
import type { IAdoptionRecord } from '../interfaces/i-adoption-record.js';
import type { IAdoptionLayout } from '../interfaces/i-adoption-layout.js';
import type { IAdoptionWorkspace } from '../interfaces/i-adoption-workspace.js';
import { AdoptionLayoutService } from './adoption-layout.service.js';
import { AdoptionReleasePathService } from './adoption-release-path.service.js';
import { AdoptionWorkspaceService } from './adoption-workspace.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-workspace-'));
const startDirectory = join(scratchDirectory, 'workspace');
const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
const json = new ReleaseJsonService();
const yamlSourceService = new YamlSourceService();
const service = new AdoptionWorkspaceService({
  gitRepositoryService,
  adoptionReleasePathService: new AdoptionReleasePathService({
    gitRepositoryService,
    releaseManifestService: new ReleaseManifestService(json),
    releaseConfigService: new ReleaseConfigService(json, yamlSourceService),
    extraFilesUpdaterService: new ExtraFilesUpdaterService(json, yamlSourceService),
    implicitVersionFilesService: new ImplicitVersionFilesService(
      json,
      new ExtraFilesUpdaterService(json, yamlSourceService),
    ),
    createCollector: (): DiagnosticCollector => new DiagnosticCollector(diagnosticCatalogue),
  }),
});
const layoutService = new AdoptionLayoutService({ gitRepositoryService });

/** The version the generators write before a release (`initialSdkVersion`). */
const unreleasedVersion = '0.1.0-alpha.1';

/** Runs git as the customer and returns stdout, trimmed; `--no-optional-locks` keeps a read a read. */
function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(
    gitExecutable,
    ['--no-optional-locks', '-c', 'core.autocrlf=false', '-C', repositoryPath, ...gitArguments],
    {
      encoding: 'utf8',
      env: {
        GIT_AUTHOR_NAME: 'customer',
        GIT_AUTHOR_EMAIL: 'customer@example.invalid',
        GIT_COMMITTER_NAME: 'customer',
        GIT_COMMITTER_EMAIL: 'customer@example.invalid',
      },
    },
  );
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/** The SHA-256 of a file, or `absent`. */
function hashFile(path: string): string {
  return existsSync(path)
    ? createHash('sha256').update(readFileSync(path)).digest('hex')
    : 'absent';
}

/**
 * What a run could change in a repository: every ref, `HEAD`, the config, the hooks, the packed
 * refs and, for a working clone, the index bytes and the status.
 */
function captureState(repositoryPath: string, isBare: boolean): readonly string[] {
  const gitDirectory = isBare ? repositoryPath : join(repositoryPath, '.git');
  const shared = [
    git(repositoryPath, 'for-each-ref', '--format=%(refname) %(objectname)'),
    git(repositoryPath, 'symbolic-ref', 'HEAD'),
    hashFile(join(gitDirectory, 'config')),
    hashFile(join(gitDirectory, 'packed-refs')),
    readdirSync(join(gitDirectory, 'hooks')).sort().join(','),
  ];
  if (isBare) {
    return shared;
  }
  return [
    ...shared,
    hashFile(join(gitDirectory, 'index')),
    git(repositoryPath, 'status', '--porcelain', '--untracked-files=all', '--ignored'),
  ];
}

/** Writes files under a directory. */
function writeFiles(directory: string, files: ReadonlyArray<readonly [string, string]>): void {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
}

/** Detects the layout in the scratch clone. */
async function detectLayout(workspace: IAdoptionWorkspace): Promise<IAdoptionLayout> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const { layout } = await layoutService.detect({
    repositoryPath: workspace.clonePath,
    collector,
  });
  if (layout === null) {
    throw new Error('the fixture was refused by the layout step');
  }
  return layout;
}

describe('AdoptionWorkspaceService', () => {
  let repository: IStainlessRepository;

  beforeAll(() => {
    mkdirSync(startDirectory);
    repository = buildStainlessRepository(scratchDirectory, 'acme-node');
    const { workingPath } = repository;
    git(workingPath, 'checkout', '--quiet', 'generated');
    writeFiles(workingPath, [['CHANGELOG.md', '# Changelog\n\n## 1.2.0\n']]);
    git(workingPath, 'add', '--all');
    git(workingPath, 'commit', '--quiet', '-m', 'chore(internal): version bump');
    git(workingPath, 'checkout', '--quiet', 'next');
    const configPath = join(workingPath, 'release-please-config.json');
    writeFiles(workingPath, [
      [
        'release-please-config.json',
        readFileSync(configPath, 'utf8').replace(
          '"extra-files": []',
          '"extra-files": ["src/version.ts", "README.md"]',
        ),
      ],
    ]);
    git(workingPath, 'commit', '--quiet', '--all', '-m', 'chore: version the client');
    writeFileSync(join(workingPath, 'uncommitted.txt'), 'the user is mid-edit\n');
  }, 60_000);

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('leaves the source repo refs and status unchanged', async () => {
    const { workingPath, mirrorPath } = repository;
    const before = [captureState(workingPath, false), captureState(mirrorPath, true)];

    const workspace = await service.createScratchClone({
      sourcePath: workingPath,
      startDirectory,
      configRepositoryPath: mirrorPath,
    });
    const layout = await detectLayout(workspace);
    writeFiles(join(workspace.outputRoot, 'typescript'), [['src/client.ts', 'export {};\n']]);
    await service.writeRegeneratedTree({
      workspace,
      layout,
      target: 'typescript',
      collector: new DiagnosticCollector(diagnosticCatalogue),
    });

    expect([captureState(workingPath, false), captureState(mirrorPath, true)]).toEqual(before);
    const userRefs = ['refs/heads', 'refs/remotes', 'refs/tags'];
    const format = '--format=%(refname) %(objectname)';
    expect(git(workspace.clonePath, 'for-each-ref', format, ...userRefs)).toBe(
      git(workingPath, 'for-each-ref', format, ...userRefs),
    );
    expect(git(workspace.clonePath, 'rev-parse', 'refs/stainlex/config-repository')).toBe(
      git(mirrorPath, 'rev-parse', 'HEAD'),
    );
    expect(git(workspace.clonePath, 'remote')).toBe('');
    expect(workspace.clonePath).toBe(join(startDirectory, '.stainlex', 'adopt', 'acme-node'));
    await service.rollback(workspace);
  });

  it('rolls back before --push by deleting the scratch directory', async () => {
    const workspace = await service.createScratchClone({
      sourcePath: repository.mirrorPath,
      startDirectory,
      configRepositoryPath: null,
    });
    expect(existsSync(join(workspace.clonePath, '.git'))).toBe(true);

    await service.rollback(workspace);

    expect(existsSync(workspace.clonePath)).toBe(false);
    expect(existsSync(join(startDirectory, '.stainlex'))).toBe(false);
    expect(existsSync(repository.mirrorPath)).toBe(true);
  });

  it('records the adoption in the scratch clone and reopens it with the record', async () => {
    const workspace = await service.createScratchClone({
      sourcePath: repository.mirrorPath,
      startDirectory,
      configRepositoryPath: null,
    });
    const record: IAdoptionRecord = {
      target: 'typescript',
      integratedBranch: 'next',
      forgeRepository: 'o/r',
      integration: {
        baseGenerated: 'a'.repeat(40),
        adoptedGenerated: 'b'.repeat(40),
        baseIntegrated: 'c'.repeat(40),
        adoptedIntegrated: null,
        conflict: {
          previousGenerated: 'a'.repeat(40),
          conflictingCommit: 'b'.repeat(40),
          conflictingPaths: ['scripts/mock'],
          isMergeVetFailure: false,
        },
        resolvedPaths: [],
      },
      acceptedChanges: [
        { kind: AcceptedDriftKind.addition, path: 'Client', description: 'Client was added' },
      ],
    };

    await service.recordAdoption(workspace, record);
    const [reopened, read] = await service.reopenScratchClone(
      repository.mirrorPath,
      startDirectory,
    );

    expect(read).toEqual(record);
    expect(reopened).toEqual({ ...workspace, createdRoot: null });
    expect(git(workspace.clonePath, 'status', '--porcelain', '--untracked-files=all')).toBe('');
    await service.rollback(workspace);
  });

  it('refuses to reopen a scratch clone that is missing or holds no record', async () => {
    await expect(
      service.reopenScratchClone(repository.mirrorPath, startDirectory),
    ).rejects.toMatchObject({ code: 'adoptionRecordMissing', exitCode: 2 });
    const workspace = await service.createScratchClone({
      sourcePath: repository.mirrorPath,
      startDirectory,
      configRepositoryPath: null,
    });

    await expect(
      service.reopenScratchClone(repository.mirrorPath, startDirectory),
    ).rejects.toBeInstanceOf(AdoptionRecordMissingException);
    const recordPath = join(workspace.clonePath, '.git', 'stainlex', 'adoption.json');
    mkdirSync(dirname(recordPath), { recursive: true });
    for (const corrupt of ['{"target": "typescript", "integ', '{"target": 1}']) {
      writeFileSync(recordPath, corrupt);

      await expect(
        service.reopenScratchClone(repository.mirrorPath, startDirectory),
      ).rejects.toThrow('truncated or edited');
    }
    await service.rollback(workspace);
  });

  it('writes T1 over G0 with the manifest version in the release-managed paths', async () => {
    const workspace = await service.createScratchClone({
      sourcePath: repository.workingPath,
      startDirectory,
      configRepositoryPath: null,
    });
    const layout = await detectLayout(workspace);
    writeFiles(join(workspace.outputRoot, 'typescript'), [
      ['package.json', `{\n  "name": "acme",\n  "version": "${unreleasedVersion}"\n}\n`],
      [
        'src/version.ts',
        `export const VERSION = '${unreleasedVersion}'; // x-release-please-version\n`,
      ],
      ['src/client.ts', 'export const revision = 3;\n'],
    ]);

    const regeneration = await service.writeRegeneratedTree({
      workspace,
      layout,
      target: 'typescript',
      collector: new DiagnosticCollector(diagnosticCatalogue),
    });

    const { clonePath } = workspace;
    const readT1 = (path: string): string => readFileSync(join(clonePath, path), 'utf8');
    expect(regeneration).toMatchObject({
      target: 'typescript',
      manifestVersion: '1.2.0',
      clonePath,
    });
    expect(git(clonePath, 'rev-parse', 'HEAD')).toBe(
      git(repository.workingPath, 'rev-parse', 'generated'),
    );
    expect(JSON.parse(readT1('package.json'))).toMatchObject({ version: '1.2.0' });
    expect(readT1('src/version.ts')).toBe(
      "export const VERSION = '1.2.0'; // x-release-please-version\n",
    );
    expect(readT1('.release-please-manifest.json')).toBe(
      `${git(repository.workingPath, 'show', 'next:.release-please-manifest.json')}\n`,
    );
    expect(readT1('CHANGELOG.md')).toBe('# Changelog\n\n## 1.2.0\n');
    expect(git(clonePath, 'status', '--porcelain', '--', 'CHANGELOG.md')).toBe('');
    await service.rollback(workspace);
  });

  it('refuses a scratch clone that already exists, changing nothing in it', async () => {
    const workspace = await service.createScratchClone({
      sourcePath: repository.mirrorPath,
      startDirectory,
      configRepositoryPath: null,
    });

    await expect(
      service.createScratchClone({
        sourcePath: repository.mirrorPath,
        startDirectory,
        configRepositoryPath: null,
      }),
    ).rejects.toThrow(AdoptionWorkspaceUnavailableException);
    expect(existsSync(join(workspace.clonePath, '.git'))).toBe(true);
    await service.rollback(workspace);
  });

  it('refuses to run from inside the repository, where the clone would change its status', async () => {
    const { workingPath } = repository;
    const before = captureState(workingPath, false);

    await expect(
      service.createScratchClone({
        sourcePath: workingPath,
        startDirectory: workingPath,
        configRepositoryPath: null,
      }),
    ).rejects.toThrow(/inside .* and change its status/);
    expect(captureState(workingPath, false)).toEqual(before);
  });

  it('refuses to run from inside the config repository, where the clone would change its status', async () => {
    const { mirrorPath } = repository;
    const configRepositoryPath = join(scratchDirectory, 'config-repository');
    mkdirSync(configRepositoryPath);
    git(configRepositoryPath, 'init', '--quiet');
    const before = git(configRepositoryPath, 'status', '--porcelain', '--untracked-files=all');

    await expect(
      service.createScratchClone({
        sourcePath: mirrorPath,
        startDirectory: configRepositoryPath,
        configRepositoryPath,
      }),
    ).rejects.toThrow(/config-repository, and change its status/);
    expect(git(configRepositoryPath, 'status', '--porcelain', '--untracked-files=all')).toBe(
      before,
    );
    expect(existsSync(join(configRepositoryPath, '.stainlex'))).toBe(false);
  });

  it('refuses the <name>/.git form of either repository like its working tree, creating nothing', async () => {
    const { workingPath, mirrorPath } = repository;
    const configRepositoryPath = join(scratchDirectory, 'config-dot-git');
    mkdirSync(configRepositoryPath);
    git(configRepositoryPath, 'init', '--quiet');
    const before = captureState(workingPath, false);

    await expect(
      service.createScratchClone({
        sourcePath: join(workingPath, '.git'),
        startDirectory: workingPath,
        configRepositoryPath: null,
      }),
    ).rejects.toThrow(AdoptionWorkspaceUnavailableException);
    await expect(
      service.createScratchClone({
        sourcePath: mirrorPath,
        startDirectory: configRepositoryPath,
        configRepositoryPath: join(configRepositoryPath, '.git'),
      }),
    ).rejects.toThrow(AdoptionWorkspaceUnavailableException);
    expect(captureState(workingPath, false)).toEqual(before);
    expect(existsSync(join(workingPath, '.stainlex'))).toBe(false);
    expect(existsSync(join(configRepositoryPath, '.stainlex'))).toBe(false);
  });

  it('refuses an extra-files entry that leaves the repository, writing nothing outside the clone', async () => {
    const { workingPath } = buildStainlessRepository(scratchDirectory, 'acme-escape');
    const configPath = join(workingPath, 'release-please-config.json');
    writeFiles(workingPath, [
      [
        'release-please-config.json',
        readFileSync(configPath, 'utf8').replace(
          '"extra-files": []',
          '"extra-files": ["../../../acme-escape/README.md"]',
        ),
      ],
    ]);
    git(workingPath, 'commit', '--quiet', '--all', '-m', 'chore: an escaping extra file');
    const readmeBefore = readFileSync(join(workingPath, 'README.md'), 'utf8');
    const workspace = await service.createScratchClone({
      sourcePath: workingPath,
      startDirectory,
      configRepositoryPath: null,
    });
    writeFiles(join(workspace.outputRoot, 'typescript'), [['README.md', '# acme 0.1.0\n']]);

    await expect(
      service.writeRegeneratedTree({
        workspace,
        layout: await detectLayout(workspace),
        target: 'typescript',
        collector: new DiagnosticCollector(diagnosticCatalogue),
      }),
    ).rejects.toThrow(ReleaseFileInvalidException);
    expect(readFileSync(join(workingPath, 'README.md'), 'utf8')).toBe(readmeBefore);
    await service.rollback(workspace);
  });

  it('refuses a start directory named ..x inside the repository', async () => {
    const { workingPath } = repository;
    const dotsDirectory = join(workingPath, '..x');
    mkdirSync(dotsDirectory);

    await expect(
      service.createScratchClone({
        sourcePath: workingPath,
        startDirectory: dotsDirectory,
        configRepositoryPath: null,
      }),
    ).rejects.toThrow(AdoptionWorkspaceUnavailableException);
    expect(existsSync(join(dotsDirectory, '.stainlex'))).toBe(false);
    rmSync(dotsDirectory, { recursive: true });
  });

  it('keeps a .stainlex directory that existed before the run, even an empty one', async () => {
    const keptStart = join(scratchDirectory, 'kept-start');
    mkdirSync(join(keptStart, '.stainlex'), { recursive: true });
    const workspace = await service.createScratchClone({
      sourcePath: repository.mirrorPath,
      startDirectory: keptStart,
      configRepositoryPath: null,
    });

    await service.rollback(workspace);

    expect(existsSync(join(keptStart, '.stainlex', 'adopt'))).toBe(false);
    expect(existsSync(join(keptStart, '.stainlex'))).toBe(true);
  });

  it('deletes the clone when the repository cannot be read', async () => {
    const notRepository = join(scratchDirectory, 'not-a-repository');
    mkdirSync(notRepository);

    await expect(
      service.createScratchClone({
        sourcePath: notRepository,
        startDirectory,
        configRepositoryPath: null,
      }),
    ).rejects.toThrow();
    expect(existsSync(join(startDirectory, '.stainlex', 'adopt', 'not-a-repository'))).toBe(false);
  });

  it('writes the version into pyproject.toml [project] for release-type python', async () => {
    const { workingPath } = buildStainlessRepository(scratchDirectory, 'acme-python');
    const configPath = join(workingPath, 'release-please-config.json');
    writeFiles(workingPath, [
      [
        'release-please-config.json',
        readFileSync(configPath, 'utf8').replace(
          '"release-type": "node"',
          '"release-type": "python"',
        ),
      ],
    ]);
    git(workingPath, 'commit', '--quiet', '--all', '-m', 'chore: a python package');
    const workspace = await service.createScratchClone({
      sourcePath: workingPath,
      startDirectory,
      configRepositoryPath: null,
    });
    writeFiles(join(workspace.outputRoot, 'python'), [
      [
        'pyproject.toml',
        `[build-system]\nversion = "9"\n\n[project]\nname = "acme"\nversion = "${unreleasedVersion}"\n`,
      ],
    ]);

    await service.writeRegeneratedTree({
      workspace,
      layout: await detectLayout(workspace),
      target: 'python',
      collector: new DiagnosticCollector(diagnosticCatalogue),
    });

    expect(readFileSync(join(workspace.clonePath, 'pyproject.toml'), 'utf8')).toBe(
      '[build-system]\nversion = "9"\n\n[project]\nname = "acme"\nversion = "1.2.0"\n',
    );
    await service.rollback(workspace);
  });
});

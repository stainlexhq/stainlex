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
import { dirname, join, sep } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { Ajv } from 'ajv';
import { afterEach, describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { ConfigFileNotFoundException } from '../exceptions/config-file-not-found.exception.js';
import { OutputPathOverlapException } from '../exceptions/output-path-overlap.exception.js';
import { SpecFileNotFoundException } from '../exceptions/spec-file-not-found.exception.js';
import { TooManyWorkspaceSpecsException } from '../exceptions/too-many-workspace-specs.exception.js';
import { WorkspaceFileExistsException } from '../exceptions/workspace-file-exists.exception.js';
import { WorkspaceFileWriteFailedException } from '../exceptions/workspace-file-write-failed.exception.js';
import type { IWorkspaceInitRequest } from '../interfaces/i-workspace-init-request.js';
import { WorkspaceFileWriterService } from './workspace-file-writer.service.js';
import { workspaceFileSchema } from '../schemas/workspace-file.schema.js';

const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
const { workspaceFileWriterService, workspaceDiscoveryService } = configModule;
const temporaryRoots: string[] = [];

/** The file `workspace init` writes, relative to the directory it runs in. */
const writtenFile = join('.stainlex', 'workspace.json');

/**
 * Builds a throwaway directory holding the given files.
 *
 * @param files - POSIX paths relative to the new root, mapped to their contents.
 * @returns the new root, an absolute OS path.
 */
function createTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-workspace-init-'));
  temporaryRoots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, ...relativePath.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return root;
}

/**
 * A request for `directory` with nothing named unless given.
 */
function requestFor(
  directory: string,
  overrides: Partial<IWorkspaceInitRequest> = {},
): IWorkspaceInitRequest {
  return { directory, specPaths: [], configPath: null, targetOutputPaths: [], ...overrides };
}

/** An absolute path below `root`, POSIX-separated, as discovery returns it. */
function posixPathIn(root: string, relativePath: string): string {
  return join(root, ...relativePath.split('/'))
    .split(sep)
    .join('/');
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('WorkspaceFileWriterService', () => {
  it('workspace init writes .stainlex/workspace.json with ../openapi.yml and the output path', () => {
    const root = createTree({
      'openapi.yml': 'openapi: 3.1.0\n',
      'stainless.yml': 'targets: {}\n',
    });
    workspaceFileWriterService.write(
      requestFor(root, {
        targetOutputPaths: [{ target: 'typescript', outputPath: 'sdks/typescript' }],
      }),
    );
    const text = readFileSync(join(root, writtenFile), 'utf8');
    expect(text).toBe(
      [
        '{',
        '  "openapi_spec": "../openapi.yml",',
        '  "stainless_config": "../stainless.yml",',
        '  "targets": {',
        '    "typescript": {',
        '      "output_path": "../sdks/typescript"',
        '    }',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
    expect(new Ajv().compile(workspaceFileSchema)(JSON.parse(text))).toBe(true);
  });

  it('discovery reads back exactly the spec, config and output path init wrote', () => {
    const root = createTree({ 'openapi.json': '{}', 'acme.stainless.yml': 'targets: {}\n' });
    const written = workspaceFileWriterService.write(
      requestFor(root, { targetOutputPaths: [{ target: 'typescript', outputPath: 'out/ts' }] }),
    );
    const discovered = workspaceDiscoveryService.discover(
      { startDirectory: root, configOverride: null, specOverrides: [], isVerbose: false },
      new DiagnosticCollector(diagnosticCatalogue),
    );
    expect(discovered).toEqual(written);
    expect(discovered.specPaths).toEqual([posixPathIn(root, 'openapi.json')]);
    expect(discovered.configPath).toBe(posixPathIn(root, 'acme.stainless.yml'));
    expect(discovered.targetOutputPaths).toEqual([
      { target: 'typescript', outputPath: posixPathIn(root, 'out/ts') },
    ]);
  });

  it('writes the named spec and config relative to the workspace file, and no targets without --output-path (D36)', () => {
    const root = createTree({ 'api/spec.yml': 'openapi: 3.1.0\n', 'conf/stainlex.yml': '' });
    workspaceFileWriterService.write(
      requestFor(root, { specPaths: ['api/spec.yml'], configPath: 'conf/stainlex.yml' }),
    );
    expect(JSON.parse(readFileSync(join(root, writtenFile), 'utf8'))).toEqual({
      openapi_spec: '../api/spec.yml',
      stainless_config: '../conf/stainlex.yml',
    });
  });

  it('writes no openapi_spec when no spec is named and neither fallback file exists', () => {
    const root = createTree({ 'stainless.yml': '' });
    workspaceFileWriterService.write(requestFor(root));
    expect(JSON.parse(readFileSync(join(root, writtenFile), 'utf8'))).toEqual({
      stainless_config: '../stainless.yml',
    });
  });

  it('workspace init over an existing file throws workspaceFileExists and leaves it byte-identical', () => {
    const existing = '{"openapi_spec": "../mine.yml" ,\r\n"targets":{}}';
    const root = createTree({ 'stainless.yml': '', '.stainless/workspace.json': existing });
    const write = (): unknown => workspaceFileWriterService.write(requestFor(root));
    expect(write).toThrow(WorkspaceFileExistsException);
    expect(readFileSync(join(root, '.stainless', 'workspace.json'), 'utf8')).toBe(existing);
  });

  it.each(['.stainlex/workspace.json', 'stainless-workspace.json'])(
    'refuses when %s already exists in the directory, and writes nothing',
    (existingName) => {
      const root = createTree({ 'stainless.yml': '', [existingName]: '{}' });
      let thrown: unknown;
      try {
        workspaceFileWriterService.write(requestFor(root));
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(WorkspaceFileExistsException);
      expect(thrown).toMatchObject({ reportedPaths: [posixPathIn(root, existingName)] });
      expect(readFileSync(join(root, existingName), 'utf8')).toBe('{}');
      expect(existsSync(join(root, '.stainlex', '.gitignore'))).toBe(false);
    },
  );

  it('refuses an output path that overlaps the project before writing anything', () => {
    const root = createTree({ 'stainless.yml': '' });
    const write = (): unknown =>
      workspaceFileWriterService.write(
        requestFor(root, { targetOutputPaths: [{ target: 'typescript', outputPath: '.' }] }),
      );
    expect(write).toThrow(OutputPathOverlapException);
    expect(existsSync(join(root, writtenFile))).toBe(false);
  });

  it('refuses more than one spec, because openapi_spec names one, and writes nothing', () => {
    const root = createTree({ 'a.yml': '', 'b.yml': '', 'stainless.yml': '' });
    expect(() =>
      workspaceFileWriterService.write(requestFor(root, { specPaths: ['a.yml', 'b.yml'] })),
    ).toThrow(TooManyWorkspaceSpecsException);
    expect(existsSync(join(root, '.stainlex'))).toBe(false);
  });

  it('leaves only workspace.json and .gitignore in .stainlex/: the temporary file it wrote first is gone', () => {
    const root = createTree({ 'stainless.yml': '' });
    workspaceFileWriterService.write(requestFor(root));
    expect(readdirSync(join(root, '.stainlex'))).toEqual(['.gitignore', 'workspace.json']);
  });

  it('writes .stainlex/workspace.json', () => {
    const root = createTree({ 'stainless.yml': '' });
    workspaceFileWriterService.write(requestFor(root));
    expect(existsSync(join(root, '.stainlex', 'workspace.json'))).toBe(true);
    expect(existsSync(join(root, '.stainless'))).toBe(false);
  });

  it('writes .stainlex/.gitignore once and never over one', () => {
    const fresh = createTree({ 'stainless.yml': '' });
    workspaceFileWriterService.write(requestFor(fresh));
    expect(readFileSync(join(fresh, '.stainlex', '.gitignore'), 'utf8')).toBe(
      '*\n!.gitignore\n!workspace.json\n',
    );

    const kept = createTree({ 'stainless.yml': '', '.stainlex/.gitignore': 'mine\n' });
    workspaceFileWriterService.write(requestFor(kept));
    expect(readFileSync(join(kept, '.stainlex', '.gitignore'), 'utf8')).toBe('mine\n');
  });

  it('refuses a named config that does not exist with configFileNotFound, and writes nothing', () => {
    const root = createTree({ 'stainless.yml': '' });
    let thrown: unknown;
    try {
      workspaceFileWriterService.write(requestFor(root, { configPath: 'missing.yml' }));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ConfigFileNotFoundException);
    expect(thrown).toMatchObject({ reportedPaths: [posixPathIn(root, 'missing.yml')] });
    expect(existsSync(join(root, '.stainlex'))).toBe(false);
  });

  it('says where a named Stainless config went after init moved it, and writes nothing', () => {
    const root = createTree({ 'api/stainlex.yml': '' });

    expect(() =>
      workspaceFileWriterService.write(requestFor(root, { configPath: 'api/stainless.yml' })),
    ).toThrow('Pass `--config api/stainlex.yml`');
    expect(existsSync(join(root, writtenFile))).toBe(false);
  });

  it('refuses a named spec that does not exist with specFileNotFound, and writes nothing', () => {
    const root = createTree({ 'stainless.yml': '' });
    let thrown: unknown;
    try {
      workspaceFileWriterService.write(requestFor(root, { specPaths: ['api/missing.yml'] }));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(SpecFileNotFoundException);
    expect(thrown).toMatchObject({ reportedPaths: [posixPathIn(root, 'api/missing.yml')] });
    expect(existsSync(join(root, '.stainlex'))).toBe(false);
  });

  it('refuses an existing workspace file before a missing spec', () => {
    const root = createTree({ 'stainless.yml': '', '.stainless/workspace.json': '{}' });
    expect(() =>
      workspaceFileWriterService.write(requestFor(root, { specPaths: ['missing.yml'] })),
    ).toThrow(WorkspaceFileExistsException);
  });

  it('turns a file system refusal into workspaceFileWriteFailed, naming the path', () => {
    const root = createTree({ 'stainless.yml': '', '.stainlex': 'a file, not a directory' });
    let thrown: unknown;
    try {
      workspaceFileWriterService.write(requestFor(root));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(WorkspaceFileWriteFailedException);
    expect(thrown).toMatchObject({ exitCode: 2, reportedPaths: [posixPathIn(root, '.stainlex')] });
    expect(readFileSync(join(root, '.stainlex'), 'utf8')).toBe('a file, not a directory');
  });

  it('refuses a directory with no config, as discovery does, and writes nothing', () => {
    const root = createTree({ 'openapi.yml': '' });
    expect(() => workspaceFileWriterService.write(requestFor(root))).toThrow(
      ConfigFileNotFoundException,
    );
    expect(existsSync(join(root, '.stainlex'))).toBe(false);
  });
});

/** An error carrying a Node system error code, as `fs.linkSync` throws. */
class LinkError extends Error {
  constructor(readonly code: string) {
    super(`${code}: link refused`);
  }
}

/** A writer whose hard link is `link`, so a spec can make it fail the way a file system would. */
function createWriterLinkingWith(
  link: (existingPath: string, newPath: string) => void,
): WorkspaceFileWriterService {
  return new WorkspaceFileWriterService(workspaceDiscoveryService, link);
}

describe('WorkspaceFileWriterService on file systems that refuse the hard link', () => {
  it.each(['EPERM', 'ENOTSUP', 'ENOSYS', 'EXDEV'])(
    'falls back to an exclusive direct write when the link is refused with %s',
    (code) => {
      const root = createTree({ 'stainless.yml': '' });
      createWriterLinkingWith(() => {
        throw new LinkError(code);
      }).write(requestFor(root));

      expect(JSON.parse(readFileSync(join(root, writtenFile), 'utf8'))).toEqual({
        stainless_config: '../stainless.yml',
      });
      expect(readdirSync(join(root, '.stainlex'))).toEqual(['.gitignore', 'workspace.json']);
    },
  );

  it('still never overwrites on the fallback: a file that appeared is workspaceFileExists and kept', () => {
    const root = createTree({ 'stainless.yml': '' });
    const winner = '{"stainless_config":"../winner.yml"}';
    const write = (): unknown =>
      createWriterLinkingWith((_existingPath, newPath) => {
        writeFileSync(newPath, winner);
        throw new LinkError('ENOTSUP');
      }).write(requestFor(root));

    expect(write).toThrow(WorkspaceFileExistsException);
    expect(readFileSync(join(root, writtenFile), 'utf8')).toBe(winner);
    expect(readdirSync(join(root, '.stainlex'))).toEqual(['workspace.json']);
  });

  it('leaves nothing behind when the link fails for another reason, and reports workspaceFileWriteFailed', () => {
    const root = createTree({ 'stainless.yml': '' });
    let thrown: unknown;
    try {
      createWriterLinkingWith(() => {
        throw new LinkError('EACCES');
      }).write(requestFor(root));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(WorkspaceFileWriteFailedException);
    expect(thrown).toMatchObject({
      reportedPaths: [posixPathIn(root, '.stainlex/workspace.json')],
    });
    expect(existsSync(join(root, '.stainlex'))).toBe(false);
  });

  it('a concurrent init that wins the race is workspaceFileExists, not the failed directory cleanup', () => {
    const root = createTree({ 'stainless.yml': '' });
    const winner = '{"stainless_config":"../winner.yml"}';
    const write = (): unknown =>
      createWriterLinkingWith((_existingPath, newPath) => {
        writeFileSync(newPath, winner);
        throw new LinkError('EEXIST');
      }).write(requestFor(root));

    expect(write).toThrow(WorkspaceFileExistsException);
    expect(readFileSync(join(root, writtenFile), 'utf8')).toBe(winner);
    expect(readdirSync(join(root, '.stainlex'))).toEqual(['workspace.json']);
  });
});

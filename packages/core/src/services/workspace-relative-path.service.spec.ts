import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ConfigDiscoveryStep,
  ConfigFileNotFoundException,
  OutputPathOverlapException,
  SpecFileNotFoundException,
} from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  NodeFileSystem,
  OutputFileWriterService,
  OutputPathNotOwnedException,
  OutputWriteFailedException,
} from '@stainlex/writer-kit';
import { assert, describe, expect, it, vi } from 'vitest';

import type { IRelativePathScope } from '../interfaces/i-relative-path-scope.js';
import { WorkspaceRelativePathService } from './workspace-relative-path.service.js';

const service = new WorkspaceRelativePathService();

/**
 * The workspace root of most cases, absolute and POSIX on the platform running the spec. Its parent
 * is asserted absent from rewritten messages, so it must not occur in their fixed text: `/work`
 * did, in `.stainless/workspace.json`.
 */
const parentOfRoot = process.platform === 'win32' ? 'C:/projects' : '/projects';
const root = `${parentOfRoot}/acme`;

/** A scope rooted at `root` that knows the workspace's config, spec and output path. */
const scope: IRelativePathScope = {
  rootDirectory: root,
  knownPaths: [`${root}/stainless.yml`, `${root}/openapi.yml`, `${root}/out/typescript`],
};

/** A short root, as in a container, whose name also appears in endpoints, pointers and URLs. */
const shortRootScope: IRelativePathScope = {
  rootDirectory: '/app',
  knownPaths: ['/app/openapi.yml'],
};

/**
 * A diagnostic with a spec location, a message and a fix.
 */
function diagnosticAt(file: string, message: string, fix: string | null = null): IDiagnostic {
  return {
    code: 'OpenAPISpecFatalError',
    severity: DiagnosticSeverity.fatal,
    message,
    location: { spec: { file, line: 1, column: 1, jsonPointer: '' }, config: null, surface: null },
    target: null,
    fix,
  };
}

/**
 * The message of one unlocated diagnostic after the rewrite.
 */
function rewriteMessage(message: string, pathScope: IRelativePathScope = scope): string {
  const [diagnostic] = service.toRelativeDiagnostics(
    [
      {
        ...diagnosticAt('openapi.yml', message),
        location: { spec: null, config: null, surface: null },
      },
    ],
    pathScope,
  );
  return diagnostic?.message ?? '';
}

describe('WorkspaceRelativePathService', () => {
  it('createStartScope resolves the start directory to an absolute POSIX root with no known paths', () => {
    const startScope = service.createStartScope('.');

    expect(startScope.rootDirectory).toBe(process.cwd().split('\\').join('/'));
    expect(startScope.knownPaths).toEqual([]);
  });

  it('createWorkspaceScope knows the workspace file, config, specs and output paths', () => {
    expect(
      service.createWorkspaceScope({
        rootDirectory: root,
        workspaceFilePath: `${root}/.stainless/workspace.json`,
        projectName: null,
        specPaths: [`${root}/openapi.yml`],
        configPath: `${root}/stainless.yml`,
        discoveryStep: ConfigDiscoveryStep.workspaceStainlessConfig,
        targetOutputPaths: [{ target: 'typescript', outputPath: `${root}/out/typescript` }],
        generatorVersion: null,
        generatorVersionLocation: null,
      }),
    ).toEqual({
      rootDirectory: root,
      knownPaths: [
        `${root}/.stainless/workspace.json`,
        `${root}/stainless.yml`,
        `${root}/openapi.yml`,
        `${root}/out/typescript`,
      ],
    });
  });

  it('makes a location file below the root relative, POSIX-separated, in its message and fix too', () => {
    const [diagnostic] = service.toRelativeDiagnostics(
      [
        diagnosticAt(
          `${root}/specs/openapi.yml`,
          `The spec file ${root}/specs/openapi.yml cannot be read.`,
          `Check ${root}/specs/openapi.yml.`,
        ),
      ],
      scope,
    );

    expect(diagnostic?.location.spec?.file).toBe('specs/openapi.yml');
    expect(diagnostic?.message).toBe('The spec file specs/openapi.yml cannot be read.');
    expect(diagnostic?.fix).toBe('Check specs/openapi.yml.');
  });

  it('keeps a surface location, which holds no path', () => {
    const surface = { target: 'typescript', symbol: 'Client.messages.create' };
    const [diagnostic] = service.toRelativeDiagnostics(
      [
        {
          ...diagnosticAt('openapi.yml', 'A break.'),
          location: { spec: null, config: null, surface },
        },
      ],
      scope,
    );

    expect(diagnostic?.location.surface).toEqual(surface);
  });

  it('makes a location file outside the root relative with .., in its message too', () => {
    const [diagnostic] = service.toRelativeDiagnostics(
      [
        diagnosticAt(
          `${parentOfRoot}/api/openapi.yml`,
          `The spec file ${parentOfRoot}/api/openapi.yml does not exist.`,
        ),
      ],
      scope,
    );

    expect(diagnostic?.location.spec?.file).toBe('../api/openapi.yml');
    expect(diagnostic?.message).toBe('The spec file ../api/openapi.yml does not exist.');
  });

  it('rewrites a known path, a path below it, the root as ./, and a trailing slash, sentence-final too', () => {
    expect(rewriteMessage(`Read ${root}/stainless.yml.`)).toBe('Read stainless.yml.');
    expect(rewriteMessage(`Wrote '${root}/out/typescript/src/index.ts'.`)).toBe(
      "Wrote 'out/typescript/src/index.ts'.",
    );
    expect(rewriteMessage(`${root} holds two configs.`)).toBe('./ holds two configs.');
    expect(rewriteMessage(`Found nothing in ${root}.`)).toBe('Found nothing in ./.');
    expect(rewriteMessage(`Found nothing in ${root}/ today.`)).toBe('Found nothing in ./ today.');
    expect(rewriteMessage(`See ${root}/stainless.yml, then ${root}/openapi.yml.`)).toBe(
      'See stainless.yml, then openapi.yml.',
    );
  });

  it('leaves an unknown path below the root and a sibling sharing its prefix alone', () => {
    expect(rewriteMessage(`${root}/notes.txt and ${root}-old are untouched.`)).toBe(
      `${root}/notes.txt and ${root}-old are untouched.`,
    );
  });

  it('never rewrites the root inside a JSON pointer, a URL or an endpoint path', () => {
    const texts = [
      'The schema #/components/schemas/app/properties/x has no type.',
      'The reference https://example.com/app/card.yaml cannot be followed.',
      '#/components/app has no type.',
      'get /app/users is not bound to any method.',
      'See #/app/x.',
    ];

    expect(texts.map((text) => rewriteMessage(text, shortRootScope))).toEqual(texts);
    expect(rewriteMessage('The spec file /app/openapi.yml does not exist.', shortRootScope)).toBe(
      'The spec file openapi.yml does not exist.',
    );
  });

  it.runIf(process.platform === 'win32')(
    'rewrites a native Windows path, backslashes included, to POSIX',
    () => {
      expect(
        rewriteMessage(
          `cannot be read: ENOENT: no such file or directory, open '${root.replaceAll('/', '\\')}\\out\\typescript\\a.ts'.`,
        ),
      ).toBe("cannot be read: ENOENT: no such file or directory, open 'out/typescript/a.ts'.");
    },
  );

  it('leaves a remote document URL and an already relative path unchanged', () => {
    const diagnostics = service.toRelativeDiagnostics(
      [
        diagnosticAt('https://example.com/schemas/card.yaml', 'Remote.'),
        diagnosticAt('.stainlex/workspace.json', 'Pinned.'),
      ],
      scope,
    );

    expect(diagnostics.map((diagnostic) => diagnostic.location.spec?.file)).toEqual([
      'https://example.com/schemas/card.yaml',
      '.stainlex/workspace.json',
    ]);
  });

  it('makes a written target output path relative to the root', () => {
    expect(
      service.toRelativeWrittenTargets(
        [
          {
            target: 'typescript',
            outputPath: `${root}/out/typescript`,
            fileCount: 3,
            hasCheckCommands: true,
            uncheckedReason: null,
            ownedOutput: null,
          },
        ],
        scope,
      ),
    ).toEqual([
      {
        target: 'typescript',
        outputPath: 'out/typescript',
        fileCount: 3,
        hasCheckCommands: true,
        uncheckedReason: null,
        ownedOutput: null,
      },
    ]);
  });

  it.each([
    [
      'configFileNotFound',
      new ConfigFileNotFoundException(`${root}/custom.yml`),
      'No config file at custom.yml. Run stainlex init to write a stainlex.yml, or name a config with --config.',
    ],
    [
      'specFileNotFound',
      new SpecFileNotFoundException(root),
      'No OpenAPI spec found from ./. Name one with --spec',
    ],
    [
      'outputPathOverlap',
      new OutputPathOverlapException(
        'typescript',
        parentOfRoot,
        `which is or contains the current directory ${root}`,
        [root],
      ),
      'targets.typescript.output_path resolves to .., which is or contains the current directory ./. A build',
    ],
    [
      'outputPathNotOwned',
      new OutputPathNotOwnedException(`${root}/out/typescript`, "'.git', a Git repository"),
      'Refusing to write the SDK to out/typescript: it holds',
    ],
    [
      'outputWriteFailed',
      new OutputWriteFailedException(
        `${root}/out/typescript`,
        `the temporary directory '${root}/out/.typescript.tmp' could not be deleted`,
        [`${root}/out/.typescript.tmp`],
      ),
      "Could not write the SDK to out/typescript: the temporary directory 'out/.typescript.tmp' could not be deleted",
    ],
  ])(
    'applyRelativePaths makes the paths in a %s message root-relative',
    (_code, exception, expected) => {
      service.applyRelativePaths(exception, scope);

      expect(exception.message).toContain(expected);
      expect(exception.message).not.toContain(parentOfRoot);
    },
  );

  it('does not rewrite a standalone / or C:/ when the root is a filesystem root', () => {
    const texts = ['The endpoint "/" is bound.', 'Read C:/ first.'];

    expect(
      texts.map((text) => rewriteMessage(text, { rootDirectory: '/', knownPaths: [] })),
    ).toEqual(texts);
    expect(
      texts.map((text) => rewriteMessage(text, { rootDirectory: 'C:/', knownPaths: [] })),
    ).toEqual(texts);
  });

  it.each([
    [
      'the rename of the previous output aside',
      (fileSystem: NodeFileSystem): void => {
        vi.spyOn(fileSystem, 'rename').mockImplementation((from, to) => {
          throw new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`);
        });
      },
    ],
    [
      'the mkdir of the output parent',
      (fileSystem: NodeFileSystem): void => {
        vi.spyOn(fileSystem, 'makeDirectory').mockImplementation((path) => {
          throw new Error(`EACCES: permission denied, mkdir '${path}'`);
        });
      },
    ],
  ])(
    'a real write failure in %s names no absolute path once rewritten',
    async (_step, breakFileSystem) => {
      const workDirectory = await mkdtemp(join(tmpdir(), 'stainlex-relative-path-'));
      try {
        const outputPath = join(workDirectory, 'out', 'typescript');
        await mkdir(outputPath, { recursive: true });
        await writeFile(join(outputPath, 'a.ts'), 'old\n');
        const fileSystem = new NodeFileSystem();
        breakFileSystem(fileSystem);
        const posixRoot = workDirectory.split('\\').join('/');
        const failure: unknown = await new OutputFileWriterService(fileSystem, {
          nextFloat: () => 0.5,
        })
          .writeAtomically(outputPath, [{ path: 'a.ts', content: 'new\n' }])
          .catch((error: unknown) => error);

        assert(failure instanceof OutputWriteFailedException);
        const exception = failure;
        service.applyRelativePaths(exception, {
          rootDirectory: posixRoot,
          knownPaths: [`${posixRoot}/out/typescript`],
        });
        expect(exception.message).not.toContain(workDirectory);
        expect(exception.message).not.toContain(posixRoot);
        expect(exception.message).toContain('out/typescript');
      } finally {
        await rm(workDirectory, { recursive: true, force: true });
      }
    },
  );
});

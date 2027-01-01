import {
  ChildProcessService,
  childProcessKillGraceMs,
  EnvService,
  ToolchainService,
} from '@stainlex/core';
import { GoSurfaceReader, PythonSurfaceReader, TypeScriptSurfaceReader } from '@stainlex/surface';

import type { IF38Language } from './interfaces/i-f38-language.js';

const environment = new EnvService();
const toolchain = new ToolchainService(environment);
const processes = new ChildProcessService(environment, childProcessKillGraceMs);

/** The TypeScript language: the release type `node` bumps `package.json` itself, and `src/version.ts` is listed. */
export const typescriptLanguage: IF38Language = {
  target: 'typescript',
  releaseType: 'node',
  extraFiles: ['src/version.ts'],
  versionFiles: {
    'package.json': /(?<=^ {2}"version": ")[^"]+/mu,
    'src/version.ts': /(?<=^export const VERSION = ')[^']+/mu,
  },
  reader: new TypeScriptSurfaceReader(),
  renameBreak: 'typescript:Acme.Customer',
};

/** The three languages F38's acceptance 1 to 5 run on, each on a history of its own SDK. */
export const f38Languages: readonly IF38Language[] = [
  typescriptLanguage,
  {
    target: 'python',
    releaseType: 'python',
    // `_version.py` carries the marker of release-please; the release type bumps `pyproject.toml` itself.
    extraFiles: ['src/acme/_version.py'],
    versionFiles: {
      'pyproject.toml': /(?<=^version = ")[^"]+/mu,
      'src/acme/_version.py': /(?<=^__version__ = ")[^"]+/mu,
    },
    reader: new PythonSurfaceReader(toolchain, processes),
    renameBreak: 'python:Acme.accounts.create',
  },
  {
    target: 'go',
    releaseType: 'go',
    // As hypeman-go's pinned release-please-config.json lists it (`H release-please-config.json`@8dd4897).
    extraFiles: ['internal/version.go'],
    versionFiles: { 'internal/version.go': /(?<=PackageVersion = ")[^"]+/u },
    reader: new GoSurfaceReader(toolchain, processes),
    renameBreak: 'go:Account',
  },
];

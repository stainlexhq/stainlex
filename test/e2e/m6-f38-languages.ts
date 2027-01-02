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

/** The TypeScript language, whose release type is `node`. */
export const typescriptLanguage: IF38Language = {
  target: 'typescript',
  releaseType: 'node',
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
    versionFiles: { 'internal/version.go': /(?<=PackageVersion = ")[^"]+/u },
    reader: new GoSurfaceReader(toolchain, processes),
    renameBreak: 'go:Customer',
  },
];

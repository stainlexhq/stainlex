import { goOfflineEnvironment, type IToolCommand, ToolchainKind } from '@stainlex/writer-kit';

import type { IBaselineTestLayout } from '../interfaces/i-baseline-test-layout.js';

/** TypeScript: every `.ts` file under `tests`, checked with `tsc --noEmit` (M6 design §3.1.4). */
export const typescriptBaselineTests: IBaselineTestLayout = {
  directories: ['tests'],
  filePattern: /\.ts$/,
};

/**
 * Python: the resource tests, the client tests and the support files they import
 * (`from tests.utils import ...`, the `tests` package marker and the fixtures), checked with
 * pyright's JSON output (M6 design §3.1.4). The paths are those of the two pinned Stainless-generated
 * Python SDKs, anthropic-sdk-python 0.90.0 and isaacus-python 12b6674c, which both have
 * `tests/api_resources/` and `tests/test_client.py`. The support files come from the baseline too, so
 * pyright never fails on a support file the new output lacks.
 */
export const pythonBaselineTests: IBaselineTestLayout = {
  directories: [
    'tests/__init__.py',
    'tests/api_resources',
    'tests/conftest.py',
    'tests/test_client.py',
    'tests/utils.py',
  ],
  filePattern: /\.py$/,
};

/** Go: every `*_test.go` file in the repository, beside the code it tests (M6 design §3.1.4). */
export const goBaselineTests: IBaselineTestLayout = {
  directories: ['.'],
  filePattern: /_test\.go$/,
};

/**
 * Python's check: pyright over the project, printing JSON that `parsePyrightCheckFailures` reads.
 * It runs on the `pyright` toolchain, the pinned npm package, not on `python -m pyright`, so one
 * install covers every pyright run. `command` is not read for a
 * non-node toolchain.
 */
export const pythonBaselineCheckCommands: readonly IToolCommand[] = [
  { command: 'pyright', toolchain: ToolchainKind.pyright, args: ['--outputjson'] },
];

/**
 * The variables both Go check commands run with: offline (`goOfflineEnvironment`), as every `go`
 * command stainlex runs, so a module the machine's cache lacks is a failure, never a download.
 */
const goBaselineCheckEnvironment = Object.entries(goOfflineEnvironment).map(([name, value]) => ({
  name,
  value,
}));

/**
 * Go's check: `go vet`, then a test run that matches no test, so every `_test.go` file is compiled
 * and nothing runs. Both print what `parseGoCheckFailures` reads.
 */
export const goBaselineCheckCommands: readonly IToolCommand[] = [
  {
    command: 'go',
    toolchain: ToolchainKind.go,
    args: ['vet', './...'],
    env: goBaselineCheckEnvironment,
  },
  {
    command: 'go',
    toolchain: ToolchainKind.go,
    args: ['test', '-run', '^$', './...'],
    env: goBaselineCheckEnvironment,
  },
];

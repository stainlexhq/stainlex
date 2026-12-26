import { pythonBaselineTests, typescriptBaselineTests } from '@stainlex/surface';
import {
  npmWorkflowNodeVersion,
  observedSetupGoActionReference,
  observedSetupNodeActionReference,
} from '@stainlex/writer-kit';

import type { IBreakingChangeTarget } from '../interfaces/i-breaking-change-target.js';

/** Where the generated workflow sits in an SDK repository. */
export const breakingChangeWorkflowPath = '.github/workflows/detect-breaking-changes.yml';

/** Where the generated script sits in an SDK repository. */
export const breakingChangeScriptPath = 'scripts/detect-breaking-changes';

/**
 * The Node setup of the TypeScript job: `actions/setup-node` at its observed tag
 * (`an-ts .github/workflows/detect-breaking-changes.yml:24-26@4368602`, task 531, with Node 20). The job installs the
 * SDK's packages, so it takes the Node that can.
 */
export const nodeSetupSteps = `      - uses: ${observedSetupNodeActionReference}
        with:
          node-version: '${npmWorkflowNodeVersion}'
`;

/**
 * The Python target: `astral-sh/setup-uv` at tag `v5` with uv 0.10.2, then `uv sync --all-extras`
 * (`an-py ...:23-28@40155da`). The check is stainlex's own, UNCONFIRMED: Stainless runs the SDK's
 * `scripts/lint` (ruff, pyright, mypy, an import check), whereas stainlex runs pyright alone, the
 * command the baseline compile check uses, because mypy excludes the tests.
 */
export const pythonBreakingChangeTarget: IBreakingChangeTarget = {
  setupSteps: `      - uses: astral-sh/setup-uv@v5
        with:
          version: '0.10.2'
      - name: Install dependencies
        run: uv sync --all-extras
`,
  restorePaths: pythonBaselineTests.directories,
  checkCommands: ['uv run python -m pyright'],
};

/**
 * The Go target: `actions/setup-go` at tag `v5` with Go from `go.mod`, and no install step
 * (`an-go ...:23-26@80df704`). The check is `go vet` and a test run that matches no test, so every
 * test file compiles and none runs; the second is Stainless's own (`an-go scripts/lint:7-14@80df704`),
 * the first is the baseline compile check's. `restorePaths` is the glob, not the layout's root:
 * the Go layout's `directories` is `.`, which would restore every file.
 */
export const goBreakingChangeTarget: IBreakingChangeTarget = {
  setupSteps: `      - uses: ${observedSetupGoActionReference}
        with:
          go-version-file: ./go.mod
`,
  restorePaths: ['*_test.go'],
  checkCommands: ['go vet ./...', "go test -run '^$' ./..."],
};

/**
 * The TypeScript target: Node first, to which the writer adds the package manager's own steps. The
 * check is the SDK's own `scripts/lint`, as Stainless's is (`an-ts scripts/lint`); the generated one
 * runs `tsc --noEmit`, which includes `tests`. UNCONFIRMED, stainlex's own: the restored path is the
 * whole `tests` directory, where Stainless's script lists eleven test files by hand
 * (`an-ts scripts/detect-breaking-changes:9-22@4368602`).
 */
export const typescriptBreakingChangeTarget: IBreakingChangeTarget = {
  setupSteps: nodeSetupSteps,
  restorePaths: typescriptBaselineTests.directories,
  checkCommands: ['bash ./scripts/lint'],
};

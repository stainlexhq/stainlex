// Renders the release workflow an SDK repository copies (F38, F41; M6 task 591): the committed
// `templates/release-workflow.yml`, with the toolchain setup steps the SDK's targets' surface readers
// need inserted before the release step, so release mode's break detection never fails only
// because the runner lacks a toolchain.
//
// - `python`: uv and the Python the Python surface reader is verified against, handed to the reader
//   through `STAINLEX_TOOLCHAIN_PYTHON`.
// - `go`: the Go the Go surface reader is verified against.
// - `typescript` (and its synonym `node`) needs no toolchain beyond the action's own Node, and a
//   target with no surface reader gets none: release mode raises `Breaking/DetectionNotRun` for it.
//
// The actions and versions are the ones stainlex's own CI installs for the readers
// (`.github/actions/setup-toolchains/action.yml`), pinned by SHA. UNCONFIRMED, not a pinned read of
// GitHub's or the actions' docs: the `astral-sh/setup-uv` inputs `enable-cache` and `version`, the
// `actions/setup-go` inputs `go-version` and `cache`, `uv python install` and `uv python find`, and
// `$GITHUB_ENV`.

import { readFileSync } from 'node:fs';

import { externalToolchains } from '../../../packages/core/src/constants/external-toolchains.constant.ts';
import { pythonGoldenInterpreterVersion } from '../../../packages/surface/src/constants/python-golden-interpreter.constant.ts';
import {
  pinnedSurfaceReaderSetupGoActionReference,
  pinnedSurfaceReaderSetupUvActionReference,
  surfaceReaderUvVersion,
} from '../../../packages/writer-kit/src/constants/github-action-references.constant.ts';
import { goGoldenToolchainVersion } from '../../../packages/writer-kit/src/constants/go-toolchain.constant.ts';
import { fillActionTag, renderActionReference } from './published-action.mjs';

/** The committed template with the action's tag: the release workflow of an SDK whose target needs no toolchain. */
export const releaseWorkflowTemplate = fillActionTag(
  readFileSync(new URL('../templates/release-workflow.yml', import.meta.url), 'utf8'),
);

/** The step the toolchain steps go before: the release mode itself. */
const releaseStepLine = `      - uses: ${renderActionReference('release')}\n`;

/** Python, for the Python surface reader. */
const pythonSteps = [
  '      - name: Install uv for Python SDKs',
  `        uses: ${pinnedSurfaceReaderSetupUvActionReference}`,
  '        with:',
  '          enable-cache: false',
  `          version: '${surfaceReaderUvVersion}'`,
  `      - name: Install Python ${pythonGoldenInterpreterVersion} for Python SDKs`,
  '        run: |',
  `          uv python install ${pythonGoldenInterpreterVersion}`,
  `          echo "${externalToolchains.python.environmentVariable}=$(uv python find ${pythonGoldenInterpreterVersion})" >> "$GITHUB_ENV"`,
];

/** Go, for the Go surface reader; `go1.27.3` is written `1.27.3` for `go-version`. */
const goSteps = [
  `      - name: Install Go ${goGoldenToolchainVersion.replace(/^go/, '')} for Go SDKs`,
  `        uses: ${pinnedSurfaceReaderSetupGoActionReference}`,
  '        with:',
  `          go-version: '${goGoldenToolchainVersion.replace(/^go/, '')}'`,
  '          cache: false',
];

/** Python's and Go's setup steps, for the workflows that build every language (`render-workflows.mjs`). */
export const languageToolchainSteps = [...pythonSteps, ...goSteps];

/** The checkout of the CLI built on a Go SDK, which the SDK's release raises to its version (M10 task 833). */
const cliCheckoutSteps = [
  '      # The CLI built on this SDK: put its repository here. The token needs `contents: write` on it too. When this step fails, the',
  '      # SDK is still released, and the release step says what to do for the CLI. A private SDK also needs GOPRIVATE and a',
  '      # git login in this job. See docs/cli/guides/release-a-cli.md in the stainlex repository.',
  '      - uses: actions/checkout@v4',
  '        continue-on-error: true',
  '        with:',
  '          repository: your-org/your-cli',
  '          path: .stainlex-cli',
  '          fetch-depth: 0',
  '          token: ${{ secrets.STAINLEX_RELEASE_TOKEN }}',
];

/** The input that names that checkout: the last line of the workflow, the release step's. */
const cliPathInputLine = '          cli_path: .stainlex-cli\n';

/** The setup steps of each target that needs a toolchain, in the fixed order they are written. */
const toolchainStepsByTarget = new Map([
  ['python', pythonSteps],
  ['go', goSteps],
]);

/**
 * Renders the release workflow for an SDK's targets.
 *
 * @param {readonly string[]} targetNames the config's enabled target names, in any order
 * @returns {string} the workflow: the template with the targets' toolchain steps before the
 *   release step, Python before Go; the template itself when no target needs one. A Go SDK
 *   with a CLI also checks the CLI's repository out
 */
export function renderReleaseWorkflow(targetNames) {
  const steps = [...toolchainStepsByTarget]
    .filter(([target]) => targetNames.includes(target))
    .flatMap(([, targetSteps]) => targetSteps);
  if (steps.length === 0) {
    return releaseWorkflowTemplate;
  }
  if (!releaseWorkflowTemplate.includes(releaseStepLine)) {
    throw new Error(
      `templates/release-workflow.yml has no '${releaseStepLine.trim()}' step to set the toolchains up before`,
    );
  }
  const isCliRaised = targetNames.includes('go') && targetNames.includes('cli');
  const allSteps = isCliRaised ? [...steps, ...cliCheckoutSteps] : steps;
  const workflow = releaseWorkflowTemplate.replace(
    releaseStepLine,
    () => `${allSteps.join('\n')}\n${releaseStepLine}`,
  );
  return isCliRaised ? `${workflow}${cliPathInputLine}` : workflow;
}

/**
 * The release workflows `dist/workflows/` ships, by path: one for an SDK whose target needs no
 * toolchain, one each for a Python and a Go SDK, and one for a Go SDK a CLI is built on. The file names are a stainlex choice.
 *
 * @param {string} header the generated-file line
 * @returns {Array<[string, string]>} the files' paths and text
 */
export function renderReleaseWorkflows(header) {
  return [
    ['workflows/stainlex-release.yml', `${header}\n${renderReleaseWorkflow([])}`],
    ['workflows/stainlex-release-python.yml', `${header}\n${renderReleaseWorkflow(['python'])}`],
    ['workflows/stainlex-release-go.yml', `${header}\n${renderReleaseWorkflow(['go'])}`],
    ['workflows/stainlex-release-go-cli.yml', `${header}\n${renderReleaseWorkflow(['go', 'cli'])}`],
  ];
}

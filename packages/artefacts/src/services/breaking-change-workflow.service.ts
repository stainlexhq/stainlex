import type { IStainlessConfig } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type ILanguageProfile,
  type IOutputFile,
  observedCheckoutActionReference,
  packageManagerCommands,
} from '@stainlex/writer-kit';

import {
  breakingChangeScriptPath,
  breakingChangeWorkflowPath,
  goBreakingChangeTarget,
  pythonBreakingChangeTarget,
  ryeBreakingChangeTarget,
  typescriptBreakingChangeTarget,
} from '../constants/breaking-change-workflow.constant.js';
import type { IBreakingChangeTarget } from '../interfaces/i-breaking-change-target.js';

/** The pull request's base commit, the script's one argument (`an-py ...:31,37@40155da`). */
const baseShaExpression = `\${{ github.event.pull_request.base.sha }}`;

/**
 * Writes the `detect-breaking-changes` CI workflow and its script, for the target the writer
 * serves, when `codeflow.detect_breaking_changes` is on (F41, M6 task 545).
 *
 * @remarks
 * The shape follows the workflow observed in three Stainless SDKs (task 531, `breaking-change-observed-v1`,
 * section 2 and 3, cited `an-py`, `an-ts`, `an-go`): one `detect_breaking_changes` job on pull
 * requests into `main` or `next`, a fetch depth of the commit count plus one, the pull request's
 * base SHA as the baseline, the base's own copy of the script, and a script that restores the base's
 * public-API tests over the current tree and compiles them without running them. Stainlex's own,
 * UNCONFIRMED choices: the fork guard (the observed one names the repository), the `usage` guard
 * on the script's argument, the pyright-only Python check, `go vet` in the Go check, the package
 * manager's own setup and install for TypeScript, and the restore of the whole `tests` directory.
 * Recorded divergence: Stainless's Python workflow also runs a `griffe` public-symbol script
 * (`an-py scripts/detect-breaking-changes.py`); stainlex omits it and compares surfaces through
 * `stainlex diff` (task 544 wires it into this workflow). Actions are pinned by the tags the
 * observed files carry, which are mutable: those files carry no SHA. The effect of the config key on Stainless's own
 * files is UNCONFIRMED; no `stainless.yml` using it is public.
 */
export class BreakingChangeWorkflowService {
  /**
   * @param languageProfile - the writer's profile, whose `target` picks the language's setup and
   *   check.
   */
  constructor(private readonly languageProfile: ILanguageProfile) {}

  /**
   * Builds the two files.
   *
   * @param model - the SDK model, for the package manager of TypeScript and of Python.
   * @param config - the validated config, for `codeflow.detect_breaking_changes`.
   * @param collector - receives one `Config/NotYetHonoured` Warning, naming the key and the target,
   *   when the key is on and the target has no compile check yet (only TypeScript, Python and Go
   *   have one), so the key is never ignored silently (P1).
   * @returns the workflow, then the script; none when the key is not `true`, or for a target with
   *   no compile check.
   */
  build(
    model: ISdkModel,
    config: IStainlessConfig,
    collector: DiagnosticCollector,
  ): readonly IOutputFile[] {
    if (config.codeflow?.detect_breaking_changes !== true) {
      return [];
    }
    const target = this.resolveTarget(model);
    if (target === null) {
      collector.add({
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.warning,
        message: `codeflow.detect_breaking_changes is not honoured for the ${this.languageProfile.target} target yet: it has no baseline compile check, so neither the workflow nor the script is written.`,
        location: { spec: null, config: null, surface: null },
        target: this.languageProfile.target,
        fix: null,
      });
      return [];
    }
    return [
      { path: breakingChangeWorkflowPath, content: this.buildWorkflow(target) },
      { path: breakingChangeScriptPath, content: this.buildScript(target) },
    ];
  }

  /**
   * Picks the language's setup, restored paths and check.
   *
   * @param model - the SDK model, for the package manager of TypeScript and of Python.
   * @returns the target, or `null` for a target with no compile check.
   */
  private resolveTarget(model: ISdkModel): IBreakingChangeTarget | null {
    switch (this.languageProfile.target) {
      case 'typescript': {
        const { install, setupSteps } = packageManagerCommands[model.client.packageManager];
        return {
          ...typescriptBreakingChangeTarget,
          setupSteps: `${typescriptBreakingChangeTarget.setupSteps}${setupSteps}      - name: Install dependencies\n        run: ${install}\n`,
        };
      }
      case 'python':
        return model.pythonTarget?.useUv === true
          ? pythonBreakingChangeTarget
          : ryeBreakingChangeTarget;
      case 'go':
        return goBreakingChangeTarget;
      default:
        return null;
    }
  }

  /**
   * Writes the workflow file.
   *
   * @param target - the language's setup steps.
   */
  private buildWorkflow(target: IBreakingChangeTarget): string {
    return `name: CI
on:
  pull_request:
    branches:
      - main
      - next

jobs:
  detect_breaking_changes:
    runs-on: ubuntu-latest
    name: detect-breaking-changes
    # Stainlex-own, UNCONFIRMED: keeps forks out without naming the repository.
    if: github.event.pull_request.head.repo.full_name == github.repository
    steps:
      - name: Calculate fetch-depth
        run: |
          echo "FETCH_DEPTH=$(expr \${{ github.event.pull_request.commits }} + 1)" >> $GITHUB_ENV

      - uses: ${observedCheckoutActionReference}
        with:
          # Ensure we can check out the pull request base in the script below.
          fetch-depth: \${{ env.FETCH_DEPTH }}

${target.setupSteps}
      - name: Detect breaking changes
        run: |
          # Prefer the base commit's copy of the script, so a pull request that deletes whole
          # files and their tests is still caught. It is absent when the base predates it.
          git checkout "${baseShaExpression}" -- ${breakingChangeScriptPath} 2>/dev/null || true
          bash ./${breakingChangeScriptPath} ${baseShaExpression}
`;
  }

  /**
   * Writes the script: restores the baseline's tests, then compiles them against the current SDK.
   *
   * @param target - the language's restored paths and check.
   */
  private buildScript(target: IBreakingChangeTarget): string {
    const restores = target.restorePaths.map(
      (path) => `git checkout "$base" -- '${path}' 2>/dev/null || true`,
    );
    return [
      '#!/usr/bin/env bash',
      '',
      'set -e',
      '',
      'cd "$(dirname "$0")/.."',
      '',
      `base="\${1:?usage: scripts/detect-breaking-changes <base-sha>}"`,
      '',
      "# Restore the base commit's public-API tests over the current tree. The current source stays.",
      '# A path missing at the base is ignored.',
      ...restores,
      '',
      '# Compile the restored tests against the current SDK and run none of them: a test that no',
      '# longer compiles is a breaking change.',
      ...target.checkCommands,
      '',
    ].join('\n');
  }
}

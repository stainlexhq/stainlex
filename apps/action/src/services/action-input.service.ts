import { basename, dirname } from 'node:path';

import { DiagnosticSeverity, FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import {
  hostedServiceActionInputs,
  type IGithubHostSettings,
  type IGitlabHostSettings,
} from '@stainlex/repo';

import { honouredActionInputs, sharedModeInputs } from '../constants/action-inputs.constant.js';
import { previewCommentAuthor } from '../constants/comment-mode.constant.js';
import {
  gitlabApiUrlVariable,
  gitlabCiVariable,
  gitlabInputVariablePrefix,
  gitlabTokenVariable,
} from '../constants/gitlab-ci.constant.js';
import { apiUrlVariable, tokenVariable } from '../constants/sync-mode.constant.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { ActionInputInvalidException } from '../exceptions/action-input-invalid.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';

/**
 * The two spellings a boolean input may take, compared lower-cased. Accepting them in any case is a
 * stainlex choice, UNCONFIRMED: GitHub's own toolkit accepts only the `true`/`True`/`TRUE` family.
 */
const booleanSpellings = ['true', 'false'];

/**
 * Reads what a workflow gave the action: its mode, from the entry path, and its inputs, from
 * `INPUT_*` (F40; M6 design §3.2.9).
 *
 * @remarks
 * GitHub passes an input `name` as the variable `INPUT_<NAME>`, upper-cased (GitHub's metadata
 * syntax docs; not a pinned read, so UNCONFIRMED). An empty value and an absent one are the same.
 */
export class ActionInputService {
  /**
   * Picks the mode from the entry file's path.
   *
   * @param entryPath - the script Node was started with, such as `<action>/dist/preview/index.mjs`.
   * @returns the mode its directory names.
   * @throws ActionInputInvalidException when the directory names no mode.
   * @remarks
   * Each sub-action's metadata starts its own entry file in its own directory, and the root
   * `action.yml` starts `build/index.mjs`. The claim that a JavaScript action's metadata has no `args`
   * or `env`, so that the path is the one thing a sub-action can vary, is UNCONFIRMED: it is not a
   * pinned read of GitHub's docs. This mechanism, and the root being `build`, are stainlex choices,
   * UNCONFIRMED against the upstream action.
   */
  resolveMode(entryPath: string): ActionMode {
    const directoryName = basename(dirname(entryPath));
    const modes = Object.values(ActionMode);
    const mode = modes.find((candidate) => String(candidate) === directoryName);
    if (mode === undefined) {
      throw new ActionInputInvalidException('mode', directoryName, modes);
    }
    return mode;
  }

  /**
   * Reads the inputs.
   *
   * @param environment - the process environment.
   * @returns the honoured inputs that were set, `fail_on`, `guess_config`,
   *   `multiple_commit_messages`, `make_comment` and `push_config_branch` parsed, and the
   *   hosted-service inputs that were set.
   * @throws ActionInputInvalidException when `fail_on`, `guess_config`,
   *   `multiple_commit_messages`, `make_comment` or `push_config_branch` has a value outside its set.
   * @remarks
   * Under GitLab CI an input is also read from its prefixed upper-case variable (`STAINLEX_OAS_PATH`),
   * which is how the GitLab template passes inputs; `INPUT_*` wins when both are set.
   */
  readInputs(environment: NodeJS.ProcessEnv): IActionInputs {
    const values = new Map<string, string>();
    for (const input of honouredActionInputs) {
      const value = this.readValue(environment, input.name);
      if (value !== null) {
        values.set(input.name, value);
      }
    }
    return {
      values,
      failOn: this.readFailOn(values.get('fail_on')),
      guessConfig: this.readBoolean('guess_config', values.get('guess_config')),
      multipleCommitMessages: values.has('multiple_commit_messages')
        ? this.readBoolean('multiple_commit_messages', values.get('multiple_commit_messages'))
        : null,
      makeComment: values.has('make_comment')
        ? this.readBoolean('make_comment', values.get('make_comment'))
        : true,
      pushConfigBranch: this.readBoolean('push_config_branch', values.get('push_config_branch')),
      ignoredInputs: hostedServiceActionInputs.filter(
        (name) => this.readValue(environment, name) !== null,
      ),
    };
  }

  /**
   * The Notes the inputs alone raise.
   *
   * @param inputs - the inputs read by {@link readInputs}.
   * @param mode - the mode that runs.
   * @returns one `Migration/HostedServiceKey` Note per hosted-service input that was set, then
   *   `Action/GuessConfigWithoutAssist` when `guess_config` is set and the mode is not `build`.
   * @remarks
   * The action registers no assist plugin (stainlex ships none, D13), so `guess_config` never drafts
   * with a model. Only `build` mode falls back to `stainlex init` (F40, wiki/03-stainless-reference
   * platform workflow lists `guess_config` under the `build` sub-action only), and it raises its own
   * Note through {@link toGuessConfigNote}; every other mode builds from the existing config. That
   * the other modes' upstream sub-actions lack the input is UNCONFIRMED: the reference read the
   * README summary, not their `action.yml`.
   */
  toInputNotes(inputs: IActionInputs, mode: ActionMode): IDiagnostic[] {
    const notes = inputs.ignoredInputs.map((name) =>
      this.toNote(
        'Migration/HostedServiceKey',
        `\`${name}\` is accepted and ignored: stainlex runs in your CI and has no hosted service.`,
        `Remove \`${name}\` from the workflow.`,
      ),
    );
    if (inputs.guessConfig && mode !== ActionMode.build) {
      notes.push(
        this.toNote(
          'Action/GuessConfigWithoutAssist',
          '`guess_config` is set and the assist plugin is off, so the existing config is used.',
          'Remove `guess_config`, or run `stainlex init` to draft a config.',
        ),
      );
    }
    return notes;
  }

  /**
   * The `Action/GuessConfigWithoutAssist` Note `build` mode raises when `guess_config` is set.
   *
   * @param draftedConfigPath - the config `stainlex init` wrote, relative to the checkout, or
   *   `null` when a config already existed and `init` did not run.
   * @returns the Note.
   * @remarks
   * Where a config exists `init` is not run: it leaves a project that is set up as it is (F9
   * acceptance 4, R40). `init` drafts the TypeScript target only (F9, `initTargets`).
   * Upstream's description of the input ("update the existing Stainless config file based on the
   * OpenAPI spec") differs from F40's fallback; F40's is followed, upstream's behaviour is
   * UNCONFIRMED.
   */
  toGuessConfigNote(draftedConfigPath: string | null): IDiagnostic {
    if (draftedConfigPath === null) {
      return this.toNote(
        'Action/GuessConfigWithoutAssist',
        '`guess_config` is set and the assist plugin is off, but a config exists, so it is used and `stainlex init` did not run: `init` never replaces a config.',
        'Remove `guess_config`: the project is already set up.',
      );
    }
    return this.toNote(
      'Action/GuessConfigWithoutAssist',
      `\`guess_config\` is set, the assist plugin is off and there was no config, so \`stainlex init\` drafted \`${draftedConfigPath}\` from the spec. It drafts the TypeScript target only.`,
      `Commit \`${draftedConfigPath}\` and remove \`guess_config\`: the draft exists in this run's checkout only.`,
    );
  }

  /**
   * One `Action/InputNotUsed` Note per honoured input that is set but the mode does not use (P1:
   * nothing is silently ignored). The one place every mode raises them.
   *
   * @param inputs - the inputs read by {@link readInputs}.
   * @param mode - the mode that ran, named in the Note.
   * @param modeInputs - the inputs the mode uses beyond `sharedModeInputs`.
   * @param reasonByInput - a mode's own wording for an input whose generic Note would mislead.
   * @returns the Notes, in the order the inputs are declared.
   */
  toUnusedInputNotes(
    inputs: IActionInputs,
    mode: ActionMode,
    modeInputs: readonly string[],
    reasonByInput: ReadonlyMap<string, string> = new Map(),
  ): IDiagnostic[] {
    const usedInputs = [...sharedModeInputs, ...modeInputs];
    return honouredActionInputs
      .map((input) => input.name)
      .filter((name) => inputs.values.has(name) && !usedInputs.includes(name))
      .map((name) =>
        this.toNote(
          'Action/InputNotUsed',
          reasonByInput.get(name) ??
            `\`${name}\` is set but ${mode} mode does not use it, so it had no effect.`,
          `Remove \`${name}\` from the workflow.`,
        ),
      );
  }

  /**
   * The settings of the GitHub host a mode comments or opens pull requests through: the repository
   * that runs the workflow, the `github_token` input or else the `GITHUB_TOKEN` variable, and the
   * REST API's base URL from `GITHUB_API_URL` when it is set, and the `preview_comment_author`
   * input, else `previewCommentAuthor`, as the one author whose marked comment counts. The one place
   * sync, comment, push and release mode read them.
   *
   * @param repository - `owner/repository`, as `GITHUB_REPOSITORY` holds it.
   * @param inputs - the inputs read by {@link readInputs}.
   * @param environment - the process environment.
   * @returns the settings for `GithubGitHost`.
   */
  toGithubHostSettings(
    repository: string,
    inputs: IActionInputs,
    environment: NodeJS.ProcessEnv,
  ): IGithubHostSettings {
    const [owner = '', name = ''] = repository.split('/');
    const apiBaseUrl = environment[apiUrlVariable];
    return {
      owner,
      repository: name,
      tokenInput: inputs.values.get('github_token'),
      environmentToken: environment[tokenVariable],
      markedCommentAuthor: inputs.values.get('preview_comment_author') ?? previewCommentAuthor,
      ...(apiBaseUrl === undefined || apiBaseUrl === '' ? {} : { apiBaseUrl }),
    };
  }

  /**
   * Whether the run is a GitLab CI job (`GITLAB_CI` is `true`; UNCONFIRMED, see
   * `gitlab-ci.constant.ts`).
   *
   * @param environment - the process environment.
   * @returns `true` under GitLab CI.
   */
  isGitlabCi(environment: NodeJS.ProcessEnv): boolean {
    return environment[gitlabCiVariable] === 'true';
  }

  /**
   * Reads one input: `INPUT_<NAME>`, else under GitLab CI `STAINLEX_<NAME>`. A bare name is never read:
   * names such as `BRANCH`, `ORG` or `LOG_LEVEL` are ordinary project variables. An empty value is unset.
   */
  /**
   * The settings of the GitLab host a mode opens merge requests through: the project that runs the
   * job, the `GITLAB_TOKEN` variable alone (a CI job token is not used, 593), and the REST API's
   * base URL from `CI_API_V4_URL` when it is set.
   *
   * @param projectPath - the project's full path, as `CI_PROJECT_PATH` holds it.
   * @param environment - the process environment.
   * @returns the settings for `GitlabReviewRequestHost`.
   */
  toGitlabHostSettings(projectPath: string, environment: NodeJS.ProcessEnv): IGitlabHostSettings {
    const apiBaseUrl = environment[gitlabApiUrlVariable];
    return {
      projectPath,
      tokenInput: undefined,
      environmentToken: environment[gitlabTokenVariable],
      ...(apiBaseUrl === undefined || apiBaseUrl === '' ? {} : { apiBaseUrl }),
    };
  }

  private readValue(environment: NodeJS.ProcessEnv, name: string): string | null {
    const upperName = name.toUpperCase();
    const inputValue = environment[`INPUT_${upperName}`] ?? '';
    const bareValue = this.isGitlabCi(environment)
      ? (environment[`${gitlabInputVariablePrefix}${upperName}`] ?? '')
      : '';
    const value = inputValue === '' ? bareValue : inputValue;
    return value === '' ? null : value;
  }

  private readFailOn(value: string | undefined): FailOnThreshold {
    if (value === undefined) {
      return FailOnThreshold.error;
    }
    const threshold = Object.values(FailOnThreshold).find(
      (candidate) => String(candidate) === value,
    );
    if (threshold === undefined) {
      throw new ActionInputInvalidException('fail_on', value, Object.values(FailOnThreshold));
    }
    return threshold;
  }

  private readBoolean(name: string, value: string | undefined): boolean {
    if (value === undefined) {
      return false;
    }
    const spelling = value.toLowerCase();
    if (!booleanSpellings.includes(spelling)) {
      throw new ActionInputInvalidException(name, value, booleanSpellings);
    }
    return spelling === 'true';
  }

  private toNote(code: string, message: string, fix: string): IDiagnostic {
    return {
      code,
      severity: DiagnosticSeverity.note,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix,
    };
  }
}

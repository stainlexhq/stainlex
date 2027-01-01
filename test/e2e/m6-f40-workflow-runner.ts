import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { parse } from 'yaml';

import {
  previewCommentArtefactName,
  previewPackagesArtefactName,
} from '../../apps/action/src/constants/preview-workflow.constant.js';
import type {
  IWorkflowFile,
  IWorkflowStep,
} from '../../apps/action/src/interfaces/i-workflow-file.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import type { IF40ActionRun } from './interfaces/i-f40-action-run.js';
import type { IF40WorkflowEvent, IF40WorkflowRun } from './interfaces/i-f40-workflow-run.js';
import type { IF40Workspace } from './interfaces/i-f40-workspace.js';
import { git, runReleasedMode } from './m6-f40-action-support.js';
import { botToken } from './m6-f40-forge-support.js';

/** How a generated workflow names a sub-action of the published action, and its release tag. */
const publishedActionPattern = /^stainlexhq\/stainlex\/(?<mode>\w+)@(?<tag>\S+)$/u;

/**
 * The actions this machine stands in for: what the setup actions install is here already, offline on the
 * seeded caches, and the script only asks whether an artefact is there.
 */
const standInActions = ['astral-sh/setup-uv', 'actions/setup-go', 'actions/github-script'];

/**
 * Runs a workflow that stainlex generates step by step, as far as that goes without GitHub, on a fresh
 * runner for each run: what the file checks out is all the run gets.
 *
 * @remarks
 * Done for real: each checkout, as a clone with the file's depth, path and repository; each step of the
 * released action, with exactly the file's inputs; and the handing over of CI artefacts. Stood in for:
 * the `run:` steps, which install tools from the network, by the tools of this machine; and the probe
 * script, by the question it asks. Anything else in the file fails the run, so a new step cannot pass
 * unseen. UNCONFIRMED, as in the generator: that GitHub runs the file this way.
 */
export class F40WorkflowRunner {
  /** The uploaded CI artefacts, one directory each. */
  private readonly artefacts: string;

  /**
   * @param workspace - the released action, the language and the repositories the file checks out.
   * @param api - the scripted forge.
   */
  constructor(
    private readonly workspace: IF40Workspace,
    private readonly api: IScriptedGithubApi,
  ) {
    this.artefacts = mkdtempSync(join(workspace.root, 'ci-artefacts-'));
  }

  /** Where the packed SDKs are once a person has downloaded and unpacked that CI artefact. */
  get packagesDirectory(): string {
    return join(this.artefacts, previewPackagesArtefactName);
  }

  /**
   * Runs one generated workflow, its example values replaced as its header tells the user to.
   *
   * @param path - the file, below the released action.
   * @param event - what started it.
   * @returns the action's runs and the other actions used.
   * @throws Error for a value, an expression, a step or a release of the action this runner does not know.
   */
  async run(path: string, event: IF40WorkflowEvent): Promise<IF40WorkflowRun> {
    const checkout = join(mkdtempSync(join(this.workspace.root, 'workflow-runner-')), 'checkout');
    const workflow = this.readWorkflow(path, event);
    const actions: IF40ActionRun[] = [];
    const usedActions: string[] = [];
    for (const step of Object.values(workflow.jobs).flatMap(({ steps }) => steps)) {
      if (!this.isStepRun(step, actions)) {
        continue;
      }
      const published = publishedActionPattern.exec(step.uses ?? '')?.groups;
      if (published === undefined) {
        const action = step.uses?.replace(/@.*$/u, '') ?? '';
        this.runOtherStep(action, step, checkout, event);
        usedActions.push(action);
      } else {
        this.assertReleased(published.tag ?? '');
        actions.push(await this.runAction(published.mode ?? '', step, checkout, event));
      }
    }
    return { actions, usedActions };
  }

  /** Checks that the tag a workflow names is the release this workspace runs. */
  private assertReleased(tag: string): void {
    const released = git(this.workspace.actionRemote, ['rev-parse', `refs/tags/${tag}`]);
    if (released !== git(this.workspace.action, ['rev-parse', 'HEAD'])) {
      throw new Error(`${tag} is not the release that runs`);
    }
  }

  /** Reads the released file and puts the user's values in. */
  private readWorkflow(path: string, { values }: IF40WorkflowEvent): IWorkflowFile {
    const text = Object.entries(values).reduce(
      (current, [example, value]) => {
        if (!current.includes(example)) {
          throw new Error(`${path} has no ${example}`);
        }
        return current.replaceAll(example, value);
      },
      readFileSync(join(this.workspace.action, path), 'utf8'),
    );
    const workflow = parse(text) as IWorkflowFile;
    const unreplaced = /<[a-z-]+>|your-org\/[a-z-]+|example\.com/u.exec(JSON.stringify(workflow));
    if (unreplaced !== null) {
      throw new Error(`${path} still holds ${unreplaced[0]}`);
    }
    return workflow;
  }

  /** Judges a step's condition: none needs every step before it to have passed. */
  private isStepRun({ if: condition }: IWorkflowStep, actions: readonly IF40ActionRun[]): boolean {
    switch (condition) {
      case undefined:
        return actions.every(({ exitCode }) => exitCode === 0);
      case `\${{ !cancelled() }}`:
        return true;
      case `\${{ steps.probe.outputs.uploaded == 'true' }}`:
        return existsSync(join(this.artefacts, previewCommentArtefactName));
      default:
        throw new Error(`unknown condition ${condition}`);
    }
  }

  /** Runs one mode of the released action in the checkout, with the step's inputs alone. */
  private runAction(
    mode: string,
    step: IWorkflowStep,
    checkout: string,
    event: IF40WorkflowEvent,
  ): Promise<IF40ActionRun> {
    const inputs = Object.entries(step.with ?? {}).map(([name, value]): [string, string] => [
      `INPUT_${name.toUpperCase()}`,
      this.resolveExpressions(String(value), checkout),
    ]);
    mkdirSync(checkout, { recursive: true });
    return runReleasedMode(
      this.workspace,
      mode,
      {
        ...event.variables,
        GITHUB_WORKSPACE: checkout,
        GITHUB_REPOSITORY: event.repository[0],
        GITHUB_API_URL: this.api.origin,
        GITHUB_EVENT_PATH: event.eventPath,
        ...Object.fromEntries(inputs),
      },
      checkout,
    );
  }

  /** Runs a step that is not the released action's. */
  private runOtherStep(
    action: string,
    step: IWorkflowStep,
    checkout: string,
    event: IF40WorkflowEvent,
  ): void {
    const readInput = (name: string): string =>
      this.resolveExpressions(String(step.with?.[name] ?? ''), checkout);
    const store = join(this.artefacts, readInput('name'));
    switch (action) {
      case 'actions/checkout': {
        const name = readInput('repository');
        const isOwn = name === '';
        this.checkOut(
          isOwn ? event.repository[1] : this.findRepository(name),
          join(checkout, readInput('path')),
          { depth: readInput('fetch-depth'), commit: isOwn ? event.commit : 'main' },
        );
        return;
      }
      case 'actions/upload-artifact':
        this.upload(join(checkout, readInput('path')), store);
        return;
      case 'actions/download-artifact':
        cpSync(store, readInput('path'), { recursive: true });
        return;
      default:
        if (step.run === undefined && !standInActions.includes(action)) {
          throw new Error(`unknown step ${JSON.stringify(step)}`);
        }
    }
  }

  /** Keeps a file, or what is in a folder, as a CI artefact; nothing when there is nothing. */
  private upload(source: string, store: string): void {
    if (existsSync(source)) {
      const isFile = statSync(source).isFile();
      cpSync(source, isFile ? join(store, basename(source)) : store, { recursive: true });
    }
  }

  /** Finds a repository a workflow names beside its own. */
  private findRepository(name: string): string {
    const path = { 'acme/acme-sdk': this.workspace.sdkRemote, 'acme/api': this.workspace.api }[
      name
    ];
    if (path === undefined) {
      throw new Error(`unknown repository ${name}`);
    }
    return path;
  }

  /**
   * Checks a repository out as `actions/checkout` does: a branch's tip on a local branch of that name, a
   * pull request's commit detached, and every other branch under `origin` only, when it is fetched at all.
   */
  private checkOut(
    origin: string,
    directory: string,
    { depth, commit }: Readonly<Record<'depth' | 'commit', string>>,
  ): void {
    const revision = git(origin, ['rev-parse', commit]);
    const branch = git(origin, [
      'for-each-ref',
      `--points-at=${revision}`,
      '--format=%(refname:short)',
      'refs/heads/main',
      'refs/heads/next',
    ]).split('\n')[0];
    mkdirSync(directory, { recursive: true });
    git(directory, ['init', '--quiet', '--initial-branch=unborn']);
    git(directory, ['remote', 'add', 'origin', pathToFileURL(origin).href]);
    const shallow = ['--depth', depth === '' ? '1' : depth, 'origin', revision];
    git(directory, ['fetch', '--quiet', ...(depth === '0' ? ['origin'] : shallow)]);
    git(directory, [
      'checkout',
      '--quiet',
      ...(branch === undefined || branch === '' ? ['--detach'] : ['-B', branch]),
      revision,
    ]);
  }

  /** Resolves the expressions the generated files use. */
  private resolveExpressions(text: string, checkout: string): string {
    return text.replaceAll(/\$\{\{ (?<name>[^}]+) \}\}/gu, (_match, name: string) => {
      if (name === 'runner.temp') {
        return join(dirname(checkout), 'temp');
      }
      if (name.startsWith('secrets.')) {
        return botToken;
      }
      if (name === 'github.event.workflow_run.id') {
        return '1';
      }
      throw new Error(`unknown expression ${name}`);
    });
  }
}

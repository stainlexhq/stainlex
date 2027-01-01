import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { type Document, isMap, isScalar, isSeq, type ParsedNode, parseDocument } from 'yaml';

import { stainlexVersion } from '../packages/core/src/constants/stainlex-version.constant.ts';
import type {
  IWorkflowConcurrency,
  IWorkflowJob,
  IWorkflowStep,
  IWorkflowValues,
} from './interfaces/ci-workflow.interface.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const releaseText = readFileSync(join(repositoryRoot, '.github/workflows/release.yml'), 'utf8');
const releaseWorkflow = parseDocument(releaseText);
const ciText = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
const ciWorkflow = parseDocument(ciText);

/** The step of the `version` job that checks the tag ref and the version (run with bash below). */
const versionCheckStepName = 'Check the tag and stainlexVersion';

/** The permissions each release job needs, and nothing more (R5: least privilege). */
const jobPermissions: Readonly<Record<string, IWorkflowValues>> = {
  version: { contents: 'read' },
  build: { contents: 'read' },
  npm: { contents: 'read', 'id-token': 'write' },
  action: { contents: 'write' },
  image: { contents: 'read', packages: 'write', 'id-token': 'write' },
  'github-release': { contents: 'write' },
};

/**
 * Finds the value under a key path in nested YAML maps, walking the parsed nodes' own items so every
 * step stays typed.
 *
 * @param node - the node to start from; absent or not a map finds nothing.
 * @param keys - the keys to follow, outermost first.
 * @returns the node at the end of the path, or `undefined` when a key is missing.
 */
function findNode(
  node: ParsedNode | null | undefined,
  keys: readonly string[],
): ParsedNode | null | undefined {
  return keys.reduce<ParsedNode | null | undefined>((current, key) => {
    if (!isMap(current)) return undefined;
    return current.items.find((pair) => isScalar(pair.key) && pair.key.value === key)?.value;
  }, node);
}

/**
 * Reads a YAML scalar node as text.
 *
 * @param node - the node, of any kind.
 * @returns the scalar's value as a string, or `undefined` when the node is absent or not a scalar.
 */
function readScalar(node: ParsedNode | null | undefined): string | undefined {
  return isScalar(node) ? String(node.value) : undefined;
}

/**
 * Reads a YAML map of scalars, such as `permissions`, `with` or `env`.
 *
 * @param node - the map node; absent or not a map reads as empty.
 * @returns each key with its value as a string.
 */
function readValues(node: ParsedNode | null | undefined): IWorkflowValues {
  if (!isMap(node)) return {};
  return Object.fromEntries(
    node.items.map((pair) => [readScalar(pair.key) ?? '', readScalar(pair.value) ?? '']),
  );
}

/**
 * Reads one step of a job.
 *
 * @param node - the step's map node.
 * @returns the step's id, name, condition, action, script, inputs and environment.
 */
function readStep(node: ParsedNode | null): IWorkflowStep {
  if (!isMap(node)) throw new Error('A workflow step is not a map.');
  return {
    id: readScalar(findNode(node, ['id'])),
    name: readScalar(findNode(node, ['name'])),
    if: readScalar(findNode(node, ['if'])),
    uses: readScalar(findNode(node, ['uses'])),
    run: readScalar(findNode(node, ['run'])),
    with: readValues(findNode(node, ['with'])),
    env: readValues(findNode(node, ['env'])),
  };
}

/**
 * Reads every job of a workflow.
 *
 * @param workflow - the parsed workflow.
 * @returns the jobs in file order.
 */
function readJobs(workflow: Document.Parsed): IWorkflowJob[] {
  const jobsNode = findNode(workflow.contents, ['jobs']);
  if (!isMap(jobsNode)) throw new Error('The workflow has no jobs map.');
  return jobsNode.items.map((pair) => {
    const jobNode = pair.value;
    if (!isMap(jobNode)) throw new Error('A workflow job is not a map.');
    const needsNode = findNode(jobNode, ['needs']);
    const stepsNode = findNode(jobNode, ['steps']);
    const permissionsNode = findNode(jobNode, ['permissions']);
    return {
      id: readScalar(pair.key) ?? '',
      uses: readScalar(findNode(jobNode, ['uses'])),
      if: readScalar(findNode(jobNode, ['if'])),
      needs: isSeq(needsNode)
        ? needsNode.items.map((item) => readScalar(item) ?? '')
        : [readScalar(needsNode)].filter((need) => need !== undefined),
      permissions: permissionsNode === undefined ? undefined : readValues(permissionsNode),
      passesSecrets: jobNode.has('secrets'),
      environment: readScalar(findNode(jobNode, ['environment'])),
      env: readValues(findNode(jobNode, ['env'])),
      steps: isSeq(stepsNode) ? stepsNode.items.map(readStep) : [],
    };
  });
}

/**
 * Reads a workflow's top-level `concurrency`.
 *
 * @param workflow - the parsed workflow.
 * @returns its group and whether a newer run cancels an older one.
 */
function readConcurrency(workflow: Document.Parsed): IWorkflowConcurrency {
  return {
    group: readScalar(findNode(workflow.contents, ['concurrency', 'group'])) ?? '',
    cancelInProgress:
      readScalar(findNode(workflow.contents, ['concurrency', 'cancel-in-progress'])) === 'true',
  };
}

/**
 * Resolves a concurrency group the way GitHub does for a run, for the two expressions `ci.yml`'s group
 * uses. A called workflow sees its caller's `github` context, so `github.workflow` is the caller's name.
 *
 * @param group - the group as written, possibly with `github.workflow` and `github.ref` expressions.
 * @param workflowName - the name of the workflow the run was started from.
 * @param ref - the ref the run is on.
 * @returns the group name; GitHub compares group names case-insensitively, so it is lower-cased.
 */
function resolveConcurrencyGroup(group: string, workflowName: string, ref: string): string {
  return group
    .replace(/\$\{\{ github\.workflow \}\}/gu, workflowName)
    .replace(/\$\{\{ github\.ref \}\}/gu, ref)
    .toLowerCase();
}

/**
 * Lists the jobs that run after a job, directly or through other jobs' `needs`.
 *
 * @param jobs - every job of the workflow.
 * @param jobId - the job to start from.
 * @returns the ids of the jobs that wait on it.
 */
function listJobsAfter(jobs: readonly IWorkflowJob[], jobId: string): string[] {
  const after = new Set<string>([jobId]);
  let grew = true;
  while (grew) {
    const before = after.size;
    for (const job of jobs) {
      if (job.needs.some((need) => after.has(need))) after.add(job.id);
    }
    grew = after.size !== before;
  }
  after.delete(jobId);
  return [...after];
}

const releaseJobs = readJobs(releaseWorkflow);
const releaseSteps = releaseJobs.flatMap((job) => job.steps);
const npmJob = releaseJobs.find((job) => job.id === 'npm');
const versionCheckRun = releaseSteps.find((step) => step.name === versionCheckStepName)?.run ?? '';
const imageJob = releaseJobs.find((job) => job.id === 'image');
const imageSteps = imageJob?.steps ?? [];

/** The images the job makes, one matrix line each: the platforms, the public repository (R-4) and the rehearsal's. */
const releasedImages = [
  {
    image: 'monitor',
    platforms: 'linux/amd64',
    imageRepository: 'ghcr.io/stainlexhq/stainlex-monitor',
    rehearsalRepository: 'ghcr.io/stainlexhq/stainlex-monitor-rehearsal',
  },
  {
    image: 'status',
    platforms: 'linux/amd64,linux/arm64',
    imageRepository: 'ghcr.io/stainlexhq/stainlex-status',
    rehearsalRepository: 'ghcr.io/stainlexhq/stainlex-status-rehearsal',
  },
];

/**
 * The condition every publishing step of the image job carries: it runs in a real release or a rehearsal, and a real
 * dry run skips it. The `version` job refuses `rehearse` without `dry-run`, so a rehearsal is always also a dry run.
 */
const publishConditionPattern = /^\$\{\{ !inputs\.dry-run \|\| inputs\.rehearse \}\}$/u;

/** The jobs a rehearsal runs on their dry-run path: it never publishes to npm, never pushes the action and never un-drafts the Release. */
const jobsDryRunInRehearsal = ['npm', 'action', 'github-release'];

/** The step of the `version` job that refuses `rehearse` with `dry-run` unticked. */
const runModeStepName = 'Check the run mode';

/** The run id the push script sees in the spec, so the rehearsal tag is known. */
const fakeRunId = '4242';

/**
 * Finds the first step of the image job whose script, or action, contains a piece of text.
 *
 * @param text - the text to look for in the step's `run`, or else in its `uses`.
 * @returns the step's index in the job, or -1 when no step has it.
 */
function findImageStepIndex(text: string): number {
  return imageSteps.findIndex(
    (step) => step.run?.includes(text) === true || step.uses?.includes(text) === true,
  );
}

/**
 * Resolves the image job's `IMAGE_REPOSITORY` the way GitHub evaluates its two expressions.
 *
 * @param image - the image's name in the matrix.
 * @param rehearse - the `rehearse` input.
 * @returns the repository the job pushes to; with an expression left in it when it is not in that form.
 */
function resolveImageRepository(image: string, rehearse: boolean): string {
  return (imageJob?.env.IMAGE_REPOSITORY ?? '')
    .replace(/\$\{\{ matrix\.image \}\}/u, image)
    .replace(/\$\{\{ inputs\.rehearse && '([^']+)' \|\| '' \}\}/u, rehearse ? '$1' : '');
}

/**
 * Runs the image job's push script with bash, its `docker` and `jq` replaced by shell functions: the fake `docker`
 * prints its arguments and pushes nothing, and the fake `jq` answers a well-formed digest.
 *
 * @param repository - the repository it pushes to.
 * @param rehearse - the `rehearse` input.
 * @returns the tags the script asked `docker buildx build` to push; empty when the script failed.
 */
function runPushScript(repository: string, rehearse: boolean): string[] {
  const pushRun = imageSteps[findImageStepIndex('--push')]?.run ?? '';
  const fakes = `docker() { printf '%s\\n' "$@"; }\njq() { echo 'sha256:${'0'.repeat(64)}'; }`;
  const variables = `export VERSION='0.1.0' REVISION='0123abc' REHEARSE='${String(rehearse)}' IMAGE_REPOSITORY='${repository}' IMAGE_FOLDER='docker/image' PLATFORMS='linux/amd64' SBOM_GENERATOR='${imageJob?.env.SBOM_GENERATOR ?? ''}' GITHUB_RUN_ID='${fakeRunId}' RUNNER_TEMP='/tmp' GITHUB_OUTPUT='/dev/null'`;
  const result = spawnSync('bash', ['-c', `${fakes}\n${variables}\n${pushRun}`], {
    encoding: 'utf8',
  });
  if (result.status !== 0) return [];
  const words = result.stdout.split('\n');
  return words.flatMap((word, index) => (word === '--tag' ? [words[index + 1] ?? ''] : []));
}

/**
 * Runs the `version` job's run-mode check with bash.
 *
 * @param rehearse - the `rehearse` input.
 * @param dryRun - the `dry-run` input.
 * @returns the script's exit status.
 */
function runRunModeCheck(rehearse: boolean, dryRun: boolean): number | null {
  const runModeRun = releaseSteps.find((step) => step.name === runModeStepName)?.run ?? '';
  const script = `export REHEARSE='${String(rehearse)}' DRY_RUN='${String(dryRun)}'\n${runModeRun}`;
  return spawnSync('bash', ['-c', script], { encoding: 'utf8' }).status;
}

/**
 * Runs the `version` job's check script with bash from the repository root.
 *
 * @param version - the `version` input.
 * @param ref - the ref the run is on (`GITHUB_REF`).
 * @returns the script's exit status.
 */
function runVersionCheck(version: string, ref: string): number | null {
  const script = `export VERSION='${version}' GITHUB_REF='${ref}'\n${versionCheckRun}`;
  return spawnSync('bash', ['-c', script], { cwd: repositoryRoot, encoding: 'utf8' }).status;
}

describe('the release workflow', () => {
  it('pins every external action by a full commit SHA', () => {
    const external = releaseSteps
      .map((step) => step.uses ?? '')
      .filter((uses) => uses !== '' && !uses.startsWith('./'));
    expect(external.length).toBeGreaterThan(0);
    expect(external.filter((uses) => !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/u.test(uses))).toEqual([]);
    const usesLines = releaseText.split('\n').filter((line) => /^\s*(- )?uses: [^.]/u.test(line));
    expect(usesLines.filter((line) => !/@[0-9a-f]{40} # v\d/u.test(line))).toEqual([]);
  });

  it('keeps credentials out of every checkout', () => {
    const checkouts = releaseSteps.filter(
      (step) => step.uses?.startsWith('actions/checkout@') === true,
    );
    expect(checkouts.length).toBeGreaterThan(0);
    expect(checkouts.map((step) => step.with['persist-credentials'])).toEqual(
      checkouts.map(() => 'false'),
    );
  });

  it('gives each job only the permissions it needs', () => {
    const workflowPermissions = findNode(releaseWorkflow.contents, ['permissions']);
    expect(isMap(workflowPermissions)).toBe(true);
    expect(readValues(workflowPermissions)).toEqual({});
    for (const job of releaseJobs) {
      expect(job.permissions, job.id).toEqual(jobPermissions[job.id]);
      const checksOut = job.steps.some(
        (step) => step.uses?.startsWith('actions/checkout@') === true,
      );
      if (checksOut) expect(job.permissions?.contents, job.id).toMatch(/^(read|write)$/u);
    }
  });

  it('packs the tarball once and hands the same file to every later job', () => {
    const packingJobs = releaseJobs.filter((job) =>
      job.steps.some((step) => step.run?.includes('pnpm pack:cli') === true),
    );
    expect(packingJobs.map((job) => job.id)).toEqual(['build']);
    const build = packingJobs[0];
    const upload = build?.steps.find(
      (step) => step.uses?.startsWith('actions/upload-artifact@') === true,
    );
    expect(upload?.with.path).toMatch(
      /^apps\/cli\/release\/stainlex-cli-\$\{\{ needs\.version\.outputs\.version \}\}\.tgz$/mu,
    );
    expect(upload?.with.path).toContain('apps/cli/release/SHA256SUMS');
    expect(build?.steps.some((step) => step.run?.includes('> SHA256SUMS') === true)).toBe(true);
    const installsAfterBuild = releaseJobs
      .filter((job) => listJobsAfter(releaseJobs, 'build').includes(job.id))
      .filter((job) =>
        job.steps.some(
          (step) =>
            step.run?.includes('pnpm install') === true ||
            step.uses === './.github/actions/setup-workspace',
        ),
      );
    expect(installsAfterBuild.map((job) => job.id)).toEqual([]);
  });

  it('has no CI gate: its safety is the required CI on the PR into main', () => {
    expect(releaseJobs.map((job) => job.id)).not.toContain('gate');
    expect(releaseJobs.filter((job) => job.needs.includes('gate'))).toEqual([]);
    expect(releaseJobs.filter((job) => job.uses !== undefined)).toEqual([]);
    expect(releaseText).not.toContain('./.github/workflows/ci.yml');
    expect(ciText).toMatch(/^ {10}- name: release-tarball$/mu);
  });

  it('runs on a push of a v* tag and by hand', () => {
    const triggers = findNode(releaseWorkflow.contents, ['on']);
    expect(isMap(triggers) && triggers.items.map((pair) => readScalar(pair.key))).toEqual([
      'push',
      'workflow_dispatch',
    ]);
    const tags = findNode(releaseWorkflow.contents, ['on', 'push', 'tags']);
    expect(isSeq(tags) && tags.items.map((tag) => readScalar(tag))).toEqual(['v*']);
    expect(findNode(releaseWorkflow.contents, ['on', 'push', 'branches'])).toBeUndefined();
  });

  it('takes the version from the tag on a tag push, and from the input otherwise', () => {
    const versionJob = releaseJobs.find((job) => job.id === 'version');
    const resolve = versionJob?.steps.find((step) => step.id === 'resolve');
    expect(resolve?.env.INPUT_VERSION).toMatch(/^\$\{\{ inputs\.version \}\}$/u);
    const outputFile = join(mkdtempSync(join(tmpdir(), 'release-resolve-')), 'output').replaceAll(
      sep,
      '/',
    );
    const run = (eventName: string, tag: string, input: string): string => {
      writeFileSync(outputFile, '');
      const script = `export EVENT_NAME='${eventName}' INPUT_VERSION='${input}' GITHUB_REF_NAME='${tag}' GITHUB_OUTPUT='${outputFile}'
${resolve?.run ?? ''}`;
      spawnSync('bash', ['-c', script], { encoding: 'utf8' });
      return readFileSync(outputFile, 'utf8').trim();
    };
    expect(run('push', 'v1.2.3', '')).toBe('version=1.2.3');
    expect(run('workflow_dispatch', 'v1.2.3', '4.5.6')).toBe('version=4.5.6');
    expect(
      versionJob?.steps.find((step) => step.name === versionCheckStepName)?.env.VERSION,
    ).toMatch(/^\$\{\{ steps\.resolve\.outputs\.version \}\}$/u);
  });

  it('refuses a version that differs from stainlexVersion', () => {
    expect(runVersionCheck(stainlexVersion, `refs/tags/v${stainlexVersion}`)).toBe(0);
    expect(runVersionCheck('9.9.9', 'refs/tags/v9.9.9')).not.toBe(0);
  });

  it('runs only on the plain tag ref refs/tags/v<version>', () => {
    expect(runVersionCheck(stainlexVersion, 'refs/heads/main')).not.toBe(0);
    expect(runVersionCheck(stainlexVersion, `refs/tags/stainlex-v${stainlexVersion}`)).not.toBe(0);
    expect(runVersionCheck(stainlexVersion, `refs/tags/${stainlexVersion}`)).not.toBe(0);
  });

  it('reads dry-run as a boolean input', () => {
    const dryRun = readValues(
      findNode(releaseWorkflow.contents, ['on', 'workflow_dispatch', 'inputs', 'dry-run']),
    );
    expect(dryRun.type).toBe('boolean');
    expect(dryRun.default).toBe('true');
    expect(releaseText).not.toContain('github.event.inputs');
    expect(releaseText).not.toMatch(/inputs\[/u);
  });

  it('never shares a concurrency group with ci.yml', () => {
    const release = readConcurrency(releaseWorkflow);
    const ci = readConcurrency(ciWorkflow);
    expect(release.cancelInProgress).toBe(false);
    expect(release.group).not.toContain('$');
    expect(ci.cancelInProgress).toBe(true);
    const releaseName = readScalar(findNode(releaseWorkflow.contents, ['name'])) ?? '';
    const ciName = readScalar(findNode(ciWorkflow.contents, ['name'])) ?? '';
    for (const ref of ['refs/tags/v0.1.0', 'refs/heads/main', 'refs/heads/release', 'release']) {
      expect(resolveConcurrencyGroup(ci.group, ciName, ref), ref).not.toBe(
        release.group.toLowerCase(),
      );
    }
    expect(releaseName).toBe('Release');
  });

  it('publishes in the npm-first-publish Environment with OIDC and provenance, and reads no secret', () => {
    expect(npmJob?.environment).toBe('npm-first-publish');
    expect(npmJob?.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(releaseText).not.toContain('secrets.');
    expect(releaseText).not.toContain('NPM_TOKEN');
    expect(npmJob?.passesSecrets).toBe(false);
    expect(
      readFileSync(join(repositoryRoot, 'tools/release/publish-cli-npm.sh'), 'utf8'),
    ).toContain('--provenance');
    expect(releaseSteps.filter((step) => step.run?.includes(`\${{`) === true)).toEqual([]);
  });

  it('verifies SHA256SUMS before publishing, and passes --dry-run when dry-run is set', () => {
    const steps = npmJob?.steps ?? [];
    const verifyIndex = steps.findIndex((step) => step.run?.includes('sha256sum --check') === true);
    const publishIndex = steps.findIndex(
      (step) => step.run?.includes('tools/release/publish-cli-npm.sh') === true,
    );
    expect(verifyIndex).toBeGreaterThanOrEqual(0);
    expect(publishIndex).toBeGreaterThan(verifyIndex);
    expect(steps[publishIndex]?.env.DRY_RUN).toMatch(/^\$\{\{ inputs\.dry-run \}\}$/u);
    expect(steps[publishIndex]?.run).toContain('--dry-run');
    expect(npmJob?.needs).toEqual(['version', 'build']);
  });
});

describe('the image job', () => {
  it('runs once for each image, and a fault in one does not stop the other', () => {
    const matrix = findNode(releaseWorkflow.contents, [
      'jobs',
      'image',
      'strategy',
      'matrix',
      'include',
    ]);
    expect(isSeq(matrix) && matrix.items.map(readValues)).toEqual(
      releasedImages.map(({ image, platforms }) => ({ image, platforms })),
    );
    const failFast = findNode(releaseWorkflow.contents, ['jobs', 'image', 'strategy', 'fail-fast']);
    expect(readScalar(failFast)).toBe('false');
    expect(imageJob?.env.IMAGE_FOLDER).toMatch(/^docker\/\$\{\{ matrix\.image \}\}$/u);
    expect(imageJob?.env.PLATFORMS).toMatch(/^\$\{\{ matrix\.platforms \}\}$/u);
  });

  it('runs a command of an arm64 image before the push, with a pinned emulator', () => {
    const emulator = imageSteps[findImageStepIndex('docker/setup-qemu-action@')];
    expect(emulator?.if).toMatch(/^\$\{\{ contains\(matrix\.platforms, 'arm64'\) \}\}$/u);
    expect(emulator?.with.image).toMatch(
      /^tonistiigi\/binfmt:qemu-v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u,
    );
    const runIndex = findImageStepIndex('docker run --rm --platform linux/arm64');
    expect(imageSteps[runIndex]?.if).toBe(emulator?.if);
    expect(runIndex).toBeGreaterThan(findImageStepIndex('--load'));
    expect(runIndex).toBeLessThan(findImageStepIndex('--push'));
  });

  it('loads, smoke-tests and scans before pushing', () => {
    const order = [
      'sha256sum --check',
      '/stainlex-cli.tgz"',
      'docker/setup-buildx-action@',
      '--load',
      '/smoke-test.sh"',
      'aquasecurity/trivy-action@',
      '--push',
      'RootFS.Layers',
      'cosign sign',
    ].map(findImageStepIndex);
    expect(
      order.every((index) => index >= 0),
      order.join(','),
    ).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(imageJob?.needs).toEqual(['version', 'build']);
    const load = imageSteps[findImageStepIndex('--load')];
    expect(load?.run).toMatch(/--platform "\$\{platform\}"/u);
    expect(load?.run).toMatch(/--build-arg "VERSION=\$\{VERSION\}"/u);
    expect(load?.run).toMatch(/--build-arg "REVISION=\$\{REVISION\}"/u);
    expect(load?.env.VERSION).toMatch(/^\$\{\{ needs\.version\.outputs\.version \}\}$/u);
    expect(load?.env.REVISION).toMatch(/^\$\{\{ github\.sha \}\}$/u);
    expect(load?.run).toMatch(/--tag "\$\{LOCAL_IMAGE\}-\$\{platform#linux\/\}"/u);
    const smoke = imageSteps[findImageStepIndex('/smoke-test.sh"')];
    expect(smoke?.run).toMatch(
      /bash "\$\{IMAGE_FOLDER\}\/smoke-test\.sh" "\$\{LOCAL_IMAGE\}-amd64"/u,
    );
    const scan = imageSteps[findImageStepIndex('aquasecurity/trivy-action@')];
    expect(scan?.with['image-ref']).toMatch(/^\$\{\{ env\.LOCAL_IMAGE \}\}-amd64$/u);
    expect(scan?.with['exit-code']).toBe('1');
    expect(scan?.with.severity).toBe('CRITICAL');
    expect(scan?.with.version).toMatch(/^v\d+\.\d+\.\d+$/u);
    expect(imageJob?.env.LOCAL_IMAGE).not.toContain('/');
  });

  it('pushes with SBOM and provenance only in the push build', () => {
    const builds = imageSteps.filter((step) => step.run?.includes('docker buildx build') === true);
    expect(builds).toHaveLength(2);
    const [load, push] = builds;
    expect(load?.run).toContain('--load');
    expect(load?.run).toContain('--provenance=false --sbom=false');
    expect(load?.run).not.toContain('--push');
    expect(push?.run).toContain('--push');
    expect(push?.run).toMatch(
      /--attest "type=sbom,generator=\$\{SBOM_GENERATOR\}" --provenance=mode=max/u,
    );
    expect(load?.run).not.toContain('--attest');
    expect(imageJob?.env.SBOM_GENERATOR).toMatch(
      /^docker\/buildkit-syft-scanner:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u,
    );
    expect(push?.run).not.toContain('--load');
    expect(push?.run).toMatch(/--platform "\$\{PLATFORMS\}"/u);
    expect(push?.env).toMatchObject(load?.env ?? {});
    const builder = imageSteps.find(
      (step) => step.uses?.startsWith('docker/setup-buildx-action@') === true,
    );
    expect(builder?.with.driver).toBe('docker-container');
    expect(builder?.with['driver-opts']).toMatch(
      /^image=moby\/buildkit:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u,
    );
  });

  it.each(releasedImages)(
    'pushes three tags of the $image image: version, minor and latest',
    (released) => {
      const { image, imageRepository } = released;
      expect(resolveImageRepository(image, false)).toBe(imageRepository);
      expect(runPushScript(imageRepository, false)).toEqual([
        `${imageRepository}:0.1.0`,
        `${imageRepository}:0.1`,
        `${imageRepository}:latest`,
      ]);
    },
  );

  it('signs the pushed digest with keyless cosign', () => {
    const push = imageSteps[findImageStepIndex('--push')];
    expect(push?.id).toBe('push');
    expect(push?.run).toContain('--metadata-file');
    expect(push?.run).toContain('"containerimage.digest"');
    expect(push?.run).toMatch(/>> "\$\{GITHUB_OUTPUT\}"/u);
    const sign = imageSteps[findImageStepIndex('cosign sign')];
    expect(sign?.env.DIGEST).toMatch(/^\$\{\{ steps\.push\.outputs\.digest \}\}$/u);
    expect(sign?.run).toMatch(/cosign sign --yes "\$\{IMAGE_REPOSITORY\}@\$\{DIGEST\}"/u);
    expect(sign?.run).not.toMatch(/--key\b/u);
    const installer = imageSteps.find(
      (step) => step.uses?.startsWith('sigstore/cosign-installer@') === true,
    );
    expect(installer?.with['cosign-release']).toMatch(/^v\d+\.\d+\.\d+$/u);
    const login = imageSteps.find((step) => step.uses?.startsWith('docker/login-action@') === true);
    expect(login?.with.registry).toBe('ghcr.io');
    expect(login?.with.password).toMatch(/^\$\{\{ github\.token \}\}$/u);
    expect(imageJob?.permissions?.['id-token']).toBe('write');
  });

  it('a real dry run still pushes nothing', () => {
    const publishing = imageSteps.filter(
      (step) =>
        step.run?.includes('--push') === true ||
        step.run?.includes('cosign sign') === true ||
        step.run?.includes('cosign verify') === true ||
        step.run?.includes('RootFS.Layers') === true ||
        step.uses?.startsWith('docker/login-action@') === true,
    );
    expect(publishing).toHaveLength(5);
    expect(publishing.filter((step) => !publishConditionPattern.test(step.if ?? ''))).toEqual([]);
    // A real dry run has `rehearse` unticked, its default, so `!inputs.dry-run || inputs.rehearse` is false.
    const rehearse = readValues(
      findNode(releaseWorkflow.contents, ['on', 'workflow_dispatch', 'inputs', 'rehearse']),
    );
    expect(rehearse.type).toBe('boolean');
    expect(rehearse.default).toBe('false');
  });

  it.each(releasedImages)(
    'a rehearsal pushes only to the rehearsal repository of the $image image',
    (released) => {
      const { image, rehearsalRepository } = released;
      expect(resolveImageRepository(image, true)).toBe(rehearsalRepository);
      expect(runPushScript(rehearsalRepository, true)).toEqual([
        `${rehearsalRepository}:rehearsal-${fakeRunId}`,
      ]);
      // Every script names the repository only through IMAGE_REPOSITORY, so the choice above is the only one.
      const [registry = ''] = rehearsalRepository.split('/');
      expect(registry).toBe('ghcr.io');
      expect(imageSteps.filter((step) => step.run?.includes(registry) === true)).toEqual([]);
    },
  );

  it('a rehearsal runs npm, action and github-release on their dry-run path', () => {
    const dryRunJobs = releaseJobs.filter((job) => jobsDryRunInRehearsal.includes(job.id));
    expect(dryRunJobs.map((job) => job.id).sort()).toEqual([...jobsDryRunInRehearsal].sort());
    // No job condition skips them; their publish steps read `inputs.dry-run`, which a rehearsal always ticks.
    expect(dryRunJobs.filter((job) => job.if !== undefined)).toEqual([]);
    expect(imageJob?.if).toBeUndefined();
  });

  it('refuses a rehearsal with dry-run unticked, in the version job', () => {
    const versionJob = releaseJobs.find((job) => job.id === 'version');
    expect(versionJob?.steps.map((step) => step.name)).toContain(runModeStepName);
    expect(runRunModeCheck(true, false)).not.toBe(0);
    expect(runRunModeCheck(true, true)).toBe(0);
    expect(runRunModeCheck(false, false)).toBe(0);
    expect(runRunModeCheck(false, true)).toBe(0);
  });

  it('a rehearsal signs and verifies with cosign', () => {
    const order = ['cosign sign', 'cosign verify'].map(findImageStepIndex);
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[1]).toBeGreaterThan(order[0] ?? 0);
    const [sign, verify] = order.map((index) => imageSteps[index]);
    expect(sign?.if).toMatch(publishConditionPattern);
    expect(verify?.if).toMatch(publishConditionPattern);
    expect(verify?.env.DIGEST).toMatch(/^\$\{\{ steps\.push\.outputs\.digest \}\}$/u);
    expect(verify?.env.VERSION).toMatch(/^\$\{\{ needs\.version\.outputs\.version \}\}$/u);
    expect(verify?.run).toMatch(/cosign verify "\$\{IMAGE_REPOSITORY\}@\$\{DIGEST\}"/u);
    expect(verify?.run).toMatch(
      /--certificate-identity "https:\/\/github\.com\/stainlexhq\/stainlex\/\.github\/workflows\/release\.yml@refs\/tags\/v\$\{VERSION\}"/u,
    );
    expect(verify?.run).toContain(
      '--certificate-oidc-issuer https://token.actions.githubusercontent.com',
    );
  });

  it('signs only after the pushed layers match the tested ones', () => {
    const order = ['--push', 'RootFS.Layers', 'cosign sign'].map(findImageStepIndex);
    expect(
      order.every((index) => index >= 0),
      order.join(','),
    ).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    const check = imageSteps[findImageStepIndex('RootFS.Layers')];
    expect(check?.env.DIGEST).toMatch(/^\$\{\{ steps\.push\.outputs\.digest \}\}$/u);
    expect(check?.run).toMatch(/docker image inspect "\$\{LOCAL_IMAGE\}-\$\{platform#linux\/\}"/u);
    expect(check?.run).toMatch(
      /docker buildx imagetools inspect "\$\{IMAGE_REPOSITORY\}@\$\{DIGEST\}"/u,
    );
    expect(check?.run).toContain('.rootfs.diff_ids');
    expect(check?.run).toMatch(/"\$\{pushed\}" != "\$\{tested\}"/u);
    expect(check?.run).toContain('exit 1');
  });
});

describe('the action job', () => {
  const actionJob = releaseJobs.find((job) => job.id === 'action');
  const publishStep = actionJob?.steps.find(
    (step) => step.run?.includes('tools/release/publish-action.sh') === true,
  );

  it('waits for npm, and so for the approval of its Environment, and only it may write beside the release', () => {
    expect(actionJob?.needs).toEqual(['version', 'build', 'npm']);
    const writers = releaseJobs.filter((job) => job.permissions?.contents === 'write');
    expect(writers.map((job) => job.id).sort()).toEqual(['action', 'github-release']);
  });

  it('publishes the dist/ that build built, hidden folders too, and installs and builds nothing', () => {
    const uploads = releaseJobs
      .find((job) => job.id === 'build')
      ?.steps.filter((step) => step.uses?.startsWith('actions/upload-artifact@') === true);
    expect(uploads?.map((step) => step.with.name)).toEqual(['cli-tarball', 'action-dist']);
    expect(uploads?.[1]?.with).toMatchObject({
      path: 'apps/action/dist/',
      'include-hidden-files': 'true',
      'if-no-files-found': 'error',
    });
    expect(actionJob?.steps.map((step) => step.uses?.split('@')[0] ?? step.name)).toEqual([
      'actions/checkout',
      'actions/download-artifact',
      'Publish the action',
    ]);
  });

  it('passes --dry-run when dry-run is set, and the token to that one step alone', () => {
    expect(publishStep?.env.DRY_RUN).toMatch(/^\$\{\{ inputs\.dry-run \}\}$/u);
    expect(publishStep?.run).toContain('publish_flags+=(--dry-run)');
    expect(publishStep?.env.GITHUB_TOKEN).toMatch(/^\$\{\{ github\.token \}\}$/u);
  });

  it('pushes tags that the v* trigger of this workflow never matches', () => {
    const script = readFileSync(join(repositoryRoot, 'tools/release/publish-action.sh'), 'utf8');
    const tags = [...script.matchAll(/^(?:moving_)?tag="(?<tag>[^"]+)"$/gmu)];
    expect(tags).toHaveLength(2);
    expect(tags.filter(({ groups }) => groups?.tag?.startsWith('action-v') !== true)).toEqual([]);
  });
});

describe('the github-release job', () => {
  const releaseJob = releaseJobs.find((job) => job.id === 'github-release');
  const releaseJobSteps = releaseJob?.steps ?? [];
  const publishStep = releaseJobSteps.find((step) => step.run?.includes('gh release') === true);

  it("attaches the tarball and SHA256SUMS to the tag's draft release", () => {
    const download = releaseJobSteps.find(
      (step) => step.uses?.startsWith('actions/download-artifact@') === true,
    );
    expect(download?.with.name).toBe('cli-tarball');
    const verifyIndex = releaseJobSteps.findIndex(
      (step) => step.run?.includes('sha256sum --check --strict SHA256SUMS') === true,
    );
    expect(verifyIndex).toBeGreaterThanOrEqual(0);
    const publishIndex = releaseJobSteps.findIndex((step) => step === publishStep);
    expect(publishIndex).toBeGreaterThan(verifyIndex);
    expect(publishStep?.run).toMatch(/gh release upload "\$\{tag\}" "\$\{asset\}"/u);
    expect(publishStep?.run).toMatch(/tag="v\$\{VERSION\}"/u);
    // The names uploaded are the bare names `build` wrote into SHA256SUMS, so `sha256sum -c` works on a download.
    expect(publishStep?.run).toMatch(/"stainlex-cli-\$\{VERSION\}\.tgz" SHA256SUMS/u);
    expect(publishStep?.run).not.toContain('--clobber');
    expect(publishStep?.run).toContain('grep -qxF');
    expect(publishStep?.env.GH_TOKEN).toMatch(/^\$\{\{ github\.token \}\}$/u);
    expect(publishStep?.env.VERSION).toMatch(/^\$\{\{ needs\.version\.outputs\.version \}\}$/u);
    expect(releaseJob?.permissions).toEqual({ contents: 'write' });
  });

  it('publishes the draft only after the npm and image jobs succeed', () => {
    expect([...(releaseJob?.needs ?? [])].sort()).toEqual(['image', 'npm', 'version']);
    const publishingJobs = releaseJobs.filter((job) =>
      job.steps.some((step) => step.run?.includes('--draft=false') === true),
    );
    expect(publishingJobs.map((job) => job.id)).toEqual(['github-release']);
    const script = publishStep?.run ?? '';
    expect(script.indexOf('gh release upload')).toBeLessThan(script.indexOf('--draft=false'));
    expect(listJobsAfter(releaseJobs, 'image')).toContain('github-release');
    expect(listJobsAfter(releaseJobs, 'npm')).toContain('github-release');
  });

  /**
   * Runs the publish step's script with bash against a stand-in `gh` that serves a draft release, so the re-run
   * paths run for real. The stand-in logs each `release` call (verb and arguments) to stdout.
   *
   * @param attachedContent - what the release already holds, by asset name; `{}` for a fresh draft.
   * @returns the script's exit status and what the stand-in `gh` logged.
   */
  function runPublishScript(attachedContent: Readonly<Record<string, string>>): {
    status: number | null;
    log: string;
  } {
    const version = '0.1.0';
    const base = mkdtempSync(join(tmpdir(), 'release-job-'));
    const local = join(base, 'local');
    const remote = join(base, 'remote');
    mkdirSync(local);
    mkdirSync(remote);
    writeFileSync(join(local, `stainlex-cli-${version}.tgz`), 'new tarball');
    writeFileSync(join(local, 'SHA256SUMS'), 'new sums');
    for (const [name, content] of Object.entries(attachedContent)) {
      writeFileSync(join(remote, name), content);
    }
    const names = Object.keys(attachedContent).join('\n');
    const standIn = [
      'gh() {',
      '  echo "gh $*"',
      '  if [[ "$1 $2" == "release view" ]]; then',
      '    if [[ "$*" == *isDraft* ]]; then echo true; else printf "%b\n" "$GH_ASSETS"; fi',
      '  fi',
      '  if [[ "$1 $2" == "release download" ]]; then',
      '    cp "$GH_REMOTE/$5" "$7/$5"',
      '  fi',
      '}',
    ].join('\n');
    const exports = [
      `export VERSION='${version}' DRY_RUN='false'`,
      `export GH_ASSETS='${names}' GH_REMOTE='${remote.replaceAll(sep, '/')}'`,
    ].join('\n');
    const script = `${exports}\n${standIn}\ncd '${local.replaceAll(sep, '/')}'\n${publishStep?.run ?? ''}`;
    const result = spawnSync('bash', ['-c', script], { encoding: 'utf8' });
    return { status: result.status, log: result.stdout };
  }

  it('skips an attached asset whose SHA-256 matches and still publishes', () => {
    const outcome = runPublishScript({
      'stainlex-cli-0.1.0.tgz': 'new tarball',
      SHA256SUMS: 'new sums',
    });
    expect(outcome.status).toBe(0);
    expect(outcome.log).not.toContain('release upload');
    expect(outcome.log).toContain('release edit v0.1.0 --draft=false');
  });

  it('uploads what is missing on a fresh draft', () => {
    const outcome = runPublishScript({});
    expect(outcome.status).toBe(0);
    expect(outcome.log).toContain('release upload v0.1.0 stainlex-cli-0.1.0.tgz');
    expect(outcome.log).toContain('release upload v0.1.0 SHA256SUMS');
  });

  it('refuses an attached asset that differs, and leaves the release a draft', () => {
    const outcome = runPublishScript({
      'stainlex-cli-0.1.0.tgz': 'stale tarball',
      SHA256SUMS: 'new sums',
    });
    expect(outcome.status).not.toBe(0);
    expect(outcome.log).not.toContain('release upload');
    expect(outcome.log).not.toContain('--draft=false');
  });

  it('leaves the release a draft in a dry run', () => {
    expect(publishStep?.env.DRY_RUN).toMatch(/^\$\{\{ inputs\.dry-run \}\}$/u);
    const script = publishStep?.run ?? '';
    // Only an explicit `true` is a dry run (a tag push has no input), and it exits before the first upload or edit.
    expect(script).toContain(`"\${DRY_RUN}" == 'true'`);
    const exitIndex = script.indexOf('exit 0');
    expect(exitIndex).toBeGreaterThan(0);
    expect(exitIndex).toBeLessThan(script.indexOf('gh release upload'));
    expect(exitIndex).toBeLessThan(script.indexOf('gh release edit'));
    expect(releaseJobSteps.filter((step) => step.run?.includes('{{') === true)).toEqual([]);
  });
});

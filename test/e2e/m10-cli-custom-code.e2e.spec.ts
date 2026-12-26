import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import type { IJsonReport } from '../../apps/cli/src/interfaces/i-json-report.js';
import { requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { replaceOnce } from '../support/replace-once.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runJson } from './e2e-support.js';
import { cliBuildTimeoutMs } from './m10-cli-support.js';
import { runGit } from './m6-f37-suite-support.js';

/**
 * M10 task 835 (F30, F37, D206): `stainlex build --integrate --push` for a customer with a CLI, from an empty
 * repository on, with a change of their own in one of the CLI's fixed runtime files. The Go SDK and the CLI are
 * clones of bare repositories, every build is the command a user types, and each merge is vetted against the Go SDK
 * in the customer's repository, their own methods included (ruling R82).
 */

const scratchRoot = resolveSuiteScratchRoot('m10-cli-custom-code');

/** The acme spec and its config, with one resource and a TypeScript target. */
const fixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');
const firstSpec = readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8');

/** The last field of the body `accounts create` sends, and the same spec with one more after it. */
const lastBodyField = '                nickname:\n                  type: string\n';
const specWithRegion = replaceOnce(
  firstSpec,
  lastBodyField,
  `${lastBodyField}                region:\n                  type: string\n`,
);

/** The runtime file every request's options come from, and the call in it the hunk follows. */
const runtimePath = 'pkg/cmd/cmdutil.go';
const optionsAnchor = '\toptions = append(options, listClientOptions(root)...)\n';

/** The company's own login, which the generator knows nothing of. */
const loginHunk =
  '\tif session := os.Getenv("ACME_SESSION"); session != "" {\n' +
  '\t\toptions = append(options, option.WithHeader("X-Acme-Session", session))\n' +
  '\t}\n';

/** An edit of a line that a change of the Go SDK's module path rewrites. */
const optionImport = '"github.com/acme/acme-go/option"';
const editedOptionImport = `${optionImport} // reviewed by the security team`;

/** A command of the company's own, on a method of the Go SDK. */
const customCommandPath = 'pkg/cmd/custom.go';
const customCommand = `package cmd

import (
	"context"

	"github.com/acme/acme-go"
)

// accountName reads the name of one account.
func accountName(ctx context.Context, client acme.Client, id string) (string, error) {
	account, err := client.Accounts.Get(ctx, id)
	if err != nil {
		return "", err
	}
	return account.Name, nil
}
`;

/** A method the company added to the Go SDK by hand, and a command of theirs that calls it. */
const customMethodPath = 'account_custom.go';
const customMethod = `package acme

import "context"

// GetName reads the name of one account.
func (r *AccountService) GetName(ctx context.Context, id string) (string, error) {
	account, err := r.Get(ctx, id)
	if err != nil {
		return "", err
	}
	return account.Name, nil
}
`;
const customMethodCommand = `package cmd

import (
	"context"

	"github.com/acme/acme-go"
)

// accountName reads the name of one account.
func accountName(ctx context.Context, client acme.Client, id string) (string, error) {
	return client.Accounts.GetName(ctx, id)
}
`;

/** The options of a Go target on the v2 surface. */
const goOptions = '{ enable_v2: true }';

/** One customer: the folder of their project and their clone of the CLI's repository. */
interface ICustomer {
  /** Holds the workspace, the two clones and their bare remotes. */
  readonly root: string;
  /** The CLI's clone. */
  readonly clone: string;
}

/** What one build is made from. */
interface IRegeneration {
  /** The spec's text. */
  readonly spec: string;
  /** `targets.go.options`, as YAML. */
  readonly goOptions: string;
  /** Changes the config's text. */
  readonly editConfig?: (config: string) => string;
  /** The command's further options. */
  readonly options?: readonly string[];
}

/** Creates a target's bare `origin` and its clone, on the branches `main`, `generated` and `next`. */
function createRepository(root: string, target: string): void {
  const remote = join(root, `remotes/acme/acme-${target}.git`);
  const clone = join(root, target);
  mkdirSync(remote, { recursive: true });
  mkdirSync(clone, { recursive: true });
  runGit(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
  runGit(clone, ['init', '--quiet', '--initial-branch=main']);
  runGit(clone, ['commit', '--quiet', '--allow-empty', '-m', 'first']);
  runGit(clone, ['branch', 'generated']);
  runGit(clone, ['branch', 'next']);
  runGit(clone, ['remote', 'add', 'origin', remote]);
  runGit(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
}

/** Runs `stainlex build --integrate --push` on a customer's project, and returns its result. */
async function regenerate({ root }: ICustomer, regeneration: IRegeneration): Promise<IJsonReport> {
  const workspace = join(root, 'workspace');
  const { spec, editConfig = (config): string => config, options = [] } = regeneration;
  const goTarget = `go: { package_name: acme, production_repo: acme/acme-go, options: ${regeneration.goOptions} }`;
  mkdirSync(join(workspace, '.stainlex'), { recursive: true });
  writeFileSync(join(workspace, 'openapi.yml'), spec);
  writeFileSync(
    join(workspace, 'stainlex.yml'),
    editConfig(
      replaceOnce(
        readFileSync(join(fixtureDirectory, 'stainlex.yml'), 'utf8'),
        'typescript: { package_name: acme }',
        `${goTarget}\n  cli: { production_repo: acme/acme-cli }`,
      ),
    ),
  );
  writeFileSync(
    join(workspace, '.stainlex/workspace.json'),
    JSON.stringify({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainlex.yml',
      targets: { go: { output_path: '../../go' }, cli: { output_path: '../../cli' } },
    }),
  );
  const { result } = await runJson(
    workspace,
    ['build', '--integrate', '--push', '--skip-tests', '--offline', ...options],
    cliBuildTimeoutMs,
  );
  return result;
}

/** Lists the diagnostics about the repositories, which a build that integrates cleanly has none of. */
function listRepositoryCodes(result: IJsonReport): readonly string[] {
  expect(result.error).toBeNull();
  return result.diagnostics.map(({ code }) => code).filter((code) => code.startsWith('Repo/'));
}

/** Changes one file on `next` of a clone and commits it, as the company's developer does. */
function editOnNext(clone: string, path: string, edit: (text: string) => string): void {
  runGit(clone, ['checkout', '--quiet', 'next']);
  const file = join(clone, path);
  writeFileSync(file, edit(existsSync(file) ? readFileSync(file, 'utf8') : ''));
  runGit(clone, ['add', '--all']);
  runGit(clone, ['commit', '--quiet', '-m', 'our own change']);
  runGit(clone, ['checkout', '--quiet', 'main']);
}

describe('a customer regenerates their CLI (M10 task 835)', () => {
  const firstCustomer = toCustomer('first');

  /** Names a customer's folders. */
  function toCustomer(name: string): ICustomer {
    const root = join(scratchRoot, name);
    return { root, clone: join(root, 'cli') };
  }

  /** Copies the first customer as their first build left them, with remotes of their own. */
  function copyCustomer(name: string): ICustomer {
    const customer = toCustomer(name);
    cpSync(join(scratchRoot, 'after-first-build'), customer.root, { recursive: true });
    for (const target of ['go', 'cli']) {
      const remote = join(customer.root, `remotes/acme/acme-${target}.git`);
      runGit(join(customer.root, target), ['remote', 'set-url', 'origin', remote]);
    }
    return customer;
  }

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    rmSync(scratchRoot, { recursive: true, force: true });
    createRepository(firstCustomer.root, 'go');
    createRepository(firstCustomer.root, 'cli');
    const result = await regenerate(firstCustomer, { spec: firstSpec, goOptions });
    expect(listRepositoryCodes(result)).toEqual([]);
    expect(result.writtenTargets.map(({ target }) => target)).toEqual(['go', 'cli']);
    cpSync(firstCustomer.root, join(scratchRoot, 'after-first-build'), { recursive: true });
  }, cliBuildTimeoutMs);

  it('pushes the first build to an empty repository', () => {
    const { clone, root } = firstCustomer;
    expect(runGit(clone, ['diff', '--name-only', 'generated', 'next'])).toBe('');
    expect(runGit(clone, ['ls-tree', '--name-only', 'next', 'go.mod'])).toBe('go.mod');
    expect(runGit(join(root, 'remotes/acme/acme-cli.git'), ['rev-parse', 'next'])).toBe(
      runGit(clone, ['rev-parse', 'next']),
    );
  });

  it(
    'brings a change of the spec to the CLI',
    async () => {
      const result = await regenerate(firstCustomer, { spec: specWithRegion, goOptions });

      expect(listRepositoryCodes(result)).toEqual([]);
      expect(runGit(firstCustomer.clone, ['show', 'next:pkg/cmd/account.go'])).toContain(
        '"region"',
      );
    },
    cliBuildTimeoutMs,
  );

  it(
    'keeps a vendor auth hunk in cmdutil.go across regeneration',
    async () => {
      const customer = copyCustomer('hunk');
      const { clone } = customer;
      editOnNext(clone, runtimePath, (text) =>
        replaceOnce(text, optionsAnchor, `${optionsAnchor}${loginHunk}`),
      );

      const result = await regenerate(customer, { spec: specWithRegion, goOptions });

      expect(listRepositoryCodes(result)).toEqual([]);
      expect(runGit(clone, ['show', 'next:pkg/cmd/account.go'])).toContain('"region"');
      expect(runGit(clone, ['show', `next:${runtimePath}`])).toContain(
        `${optionsAnchor}${loginHunk}`,
      );
      // The company's change is the only difference from what the generator wrote.
      expect(runGit(clone, ['diff', '--name-only', 'generated', 'next'])).toBe(runtimePath);
    },
    cliBuildTimeoutMs,
  );

  it(
    'reports a hunk that conflicts, and never drops it',
    async () => {
      const customer = copyCustomer('conflict');
      const { clone } = customer;
      editOnNext(clone, runtimePath, (text) => replaceOnce(text, optionImport, editedOptionImport));
      const next = runGit(clone, ['rev-parse', 'next']);

      const result = await regenerate(customer, {
        spec: firstSpec,
        goOptions: '{ enable_v2: true, go_module_path_override: example.com/acme-go }',
      });

      expect(listRepositoryCodes(result)).toContain('Repo/ConflictPrOpened');
      expect(runGit(clone, ['rev-parse', 'next'])).toBe(next);
      expect(runGit(clone, ['show', `next:${runtimePath}`])).toContain(editedOptionImport);
    },
    cliBuildTimeoutMs,
  );

  it(
    'checks custom code against the methods the customer added to their Go SDK',
    async () => {
      const customer = copyCustomer('custom-method');
      const { clone } = customer;
      editOnNext(join(customer.root, 'go'), customMethodPath, () => customMethod);
      editOnNext(clone, customCommandPath, () => customMethodCommand);

      const result = await regenerate(customer, { spec: specWithRegion, goOptions });

      expect(listRepositoryCodes(result)).toEqual([]);
      expect(runGit(clone, ['show', 'next:pkg/cmd/account.go'])).toContain('"region"');
      expect(runGit(clone, ['show', `next:${customCommandPath}`])).toContain('Accounts.GetName');
    },
    cliBuildTimeoutMs,
  );

  it(
    'brings a new method to the CLI while the Go SDK waits for its conflict review',
    async () => {
      const customer = copyCustomer('sdk-conflict');
      const { clone } = customer;
      // The next build changes this line's type.
      editOnNext(join(customer.root, 'go'), 'account.go', (text) =>
        text.replace(/^(\tNickname +param\.\S+ .*)$/mu, '$1 // our own note'),
      );

      // `next` of the Go SDK keeps `Accounts.Get`, and only the generated one has `Accounts.Fetch`.
      const result = await regenerate(customer, {
        spec: replaceOnce(firstSpec, lastBodyField, lastBodyField.replace('string', 'integer')),
        goOptions,
        editConfig: (config) => replaceOnce(config, '      retrieve: get ', '      fetch: get '),
      });

      expect(result.error).toBeNull();
      expect(
        result.diagnostics
          .filter(({ code }) => code.startsWith('Repo/'))
          .map(({ code, target }) => `${code} ${String(target)}`),
      ).toEqual(['Repo/ConflictPrOpened go']);
      expect(runGit(clone, ['show', 'next:pkg/cmd/account.go'])).toContain('.Accounts.Fetch(');
    },
    cliBuildTimeoutMs,
  );

  it(
    'reports custom code that only the new Go SDK breaks, and does not land the build',
    async () => {
      const customer = copyCustomer('sdk-break');
      const { clone } = customer;
      editOnNext(clone, customCommandPath, () => customCommand);
      const next = runGit(clone, ['rev-parse', 'next']);

      // Without `retrieve`, the Go SDK has no `Accounts.Get`: the code that `next` holds fails against it too.
      const result = await regenerate(customer, {
        spec: firstSpec,
        goOptions,
        editConfig: (config) =>
          replaceOnce(config, '      retrieve: get /accounts/{account_id}\n', ''),
      });

      expect(listRepositoryCodes(result)).toContain('Repo/MergeVetFailed');
      expect(listRepositoryCodes(result)).not.toContain('Repo/MergeVetAlreadyFailing');
      const failure = result.diagnostics.find(({ code }) => code === 'Repo/MergeVetFailed');
      expect(failure?.message).toContain(customCommandPath);
      expect(runGit(clone, ['rev-parse', 'next'])).toBe(next);
    },
    cliBuildTimeoutMs,
  );

  it(
    'says what to do when the build leaves out the Go SDK',
    async () => {
      const result = await regenerate(copyCustomer('cli-only'), {
        spec: firstSpec,
        goOptions,
        options: ['--target', 'cli'],
      });

      expect(result.error).toMatchObject({ code: 'dependencyOutputMissing', exitCode: 2 });
      expect(result.error?.message).toContain('add --target go');
    },
    cliBuildTimeoutMs,
  );
});

import type { IFernCliSettings } from '../interfaces/i-fern-cli-settings.js';

/**
 * Where a Fern project keeps its files, and what each Fern setting becomes (M19 design appendix �6.1,
 * `wiki/04-migration/from-fern-v1.md` �1��2).
 */

/** The folder that holds a Fern project, below the directory `init` runs in. */
export const fernDirectoryName = 'fern';

/** The file that marks a Fern project; it holds the organization and the pinned Fern CLI version. */
export const fernConfigFileName = 'fern.config.json';

/** The legacy SDK config file (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml). */
export const generatorsFileName = 'generators.yml';

/** The current SDK config file (https://buildwithfern.com/learn/sdks/reference/sdk-config). */
export const sdkConfigFileName = 'sdk-config.yml';

/** The folder that holds one folder per API when a project has several (`fern/apis/<name>/`). */
export const apisDirectoryName = 'apis';

/** The folder of a Fern Definition, which stainlex cannot read. */
export const definitionDirectoryName = 'definition';

/** The file of paths Fern's generator never touches, in each SDK repository. */
export const fernIgnoreFileName = '.fernignore';

/** The command that turns a Fern Definition into OpenAPI (https://buildwithfern.com/learn/cli-api-reference/cli-reference/general-commands). */
export const fernExportCommand = 'fern export path/to/openapi.yml';

/**
 * The generators Fern documents, by name without the optional `fernapi/` prefix, and the stainlex
 * target each becomes (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml lists the
 * four SDK names, and the CLI generator's configuration page the fifth:
 * https://buildwithfern.com/learn/cli-generator/legacy/get-started/configuration, retrieved 2026-12-26).
 */
export const fernGeneratorTargets: Readonly<Record<string, string>> = {
  'fern-typescript-sdk': 'typescript',
  'fern-python-sdk': 'python',
  'fern-go-sdk': 'go',
  'fern-php-sdk': 'php',
  'fern-cli-generator': 'cli',
};

/** The `fernapi/` prefix Fern's own generator images carry. */
export const fernGeneratorPrefix = 'fernapi/';

/**
 * The `language` values of an `sdk-config.yml` target that are stainlex target names too
 * (https://buildwithfern.com/learn/sdks/reference/sdk-config). `swift`, `rust` and `mcp` are not
 * here: they have no target of that name.
 */
export const sdkConfigTargetLanguages: readonly string[] = [
  'typescript',
  'python',
  'java',
  'kotlin',
  'go',
  'csharp',
  'php',
  'ruby',
  'cli',
  'terraform',
];

/** The spec kinds a `generators.yml` `api.specs[]` entry can hold besides OpenAPI, which stainlex cannot read. */
export const unsupportedSpecKeys: readonly string[] = ['asyncapi', 'proto', 'openrpc', 'conjure'];

/** The `type` values of an `sdk-config.yml` `source.specs[]` entry stainlex reads as OpenAPI. */
export const sdkConfigOpenapiTypes: readonly string[] = ['openapi', 'swagger'];

/**
 * The top-level `generators.yml` keys that have no effect on a stainlex SDK, with why, in the order
 * they are reported (from-fern �2 "Cannot map").
 */
export const generatorsKeysNotImported: ReadonlyArray<readonly [key: string, why: string]> = [
  ['whitelabel', 'it is a Fern hosting feature'],
  ['metadata', 'package metadata has no stainlex key beyond the license'],
  ['readme', 'Fern README sections have no stainlex key'],
  ['aliases', 'it is Fern CLI grouping'],
  ['default-group', 'it is Fern CLI grouping'],
  ['autorelease', 'stainlex releases through a release pull request'],
  ['replay', 'Fern Replay history lives in git, and `stainlex adopt` handles it'],
  ['snippets', 'the Fern snippet API is hosted'],
];

/** The top-level `sdk-config.yml` keys with no effect on a stainlex SDK (from-fern �1, �2). */
export const sdkConfigKeysNotImported: ReadonlyArray<readonly [key: string, why: string]> = [
  ['replay', 'Fern Replay history lives in git, and `stainlex adopt` handles it'],
  ['docs', 'Fern docs and snippet settings are hosted'],
];

/** The docs file Fern keeps beside the SDK config, which belongs to the docs site (F45). */
export const fernDocsFileName = 'docs.yml';

/** The top-level `generators.yml` keys whose settings are not carried, so the SDK may differ (from-fern �2). */
export const generatorsKeysNoEquivalent: ReadonlyArray<readonly [key: string, why: string]> = [
  [
    'auth-schemes',
    'its token and header settings are not carried; set client_settings.opts by hand',
  ],
];

/** The CLI settings of a target that is no CLI. */
export const noFernCliSettings: IFernCliSettings = { binaryName: null, homebrewTap: null };

/** The stainlex target Fern's CLI generator becomes. */
export const cliTargetName = 'cli';

/** The key that holds the CLI binary name, below `config` in `generators.yml` or `generation` in `sdk-config.yml`. */
export const cliBinaryNameKey = 'binaryName';

/** The key that holds the CLI's release channels, below `config` or `output`. */
export const cliDistributionKey = 'distribution';

/** The config file an import writes, next to the directory `init` runs in. */
export const stainlexConfigFileName = 'stainlex.yml';

/** The Fern workflow files a project keeps in `.github/workflows/`, by name prefix. */
export const fernWorkflowPrefix = 'fern-';

/** The secret Fern's hosted generation reads. */
export const fernTokenSecretName = 'FERN_TOKEN';

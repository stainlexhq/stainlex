import eslint from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * ---------------------------------------------------------------------------
 * The size and complexity budget
 * ---------------------------------------------------------------------------
 *
 * These numbers exist to force extraction, not to punish. When you hit one, the fix is always
 * the same: pull a well-named unit out. **Never** an `eslint-disable` — a suppressed cap is a
 * file nobody will ever split, and the reference codebase this project replaces is what that
 * looks like after three years.
 *
 * Blank lines and comments do not count, so documenting a function costs nothing.
 *
 * `cognitiveComplexity` is the one worth understanding: unlike cyclomatic `complexity`, it
 * charges extra for *nesting*, so `if` inside `for` inside `try` scores far worse than three
 * flat branches. It is the closest mechanical proxy for "hard to read", which is the thing we
 * actually care about.
 */
const budget = {
  fileLines: 300,
  functionLines: 60,
  statementsPerFunction: 15,
  cyclomaticComplexity: 8,
  cognitiveComplexity: 10,
  nestedBlockDepth: 3,
  nestedCallbacks: 3,
  parameters: 4,
};

/** Tests describe scenarios, so they are allowed to be long. They are not allowed to be wrong. */
const testBudget = {
  fileLines: 800,
  functionLines: 400,
  statementsPerFunction: 60,
  nestedCallbacks: 6,
};

/**
 * The size and complexity rules, shared by production code so the numbers live in one place.
 *
 * @param {typeof budget} limits the budget to apply
 * @returns {Record<string, unknown>} an ESLint rules object
 */
function sizeRules(limits) {
  return {
    'max-lines': ['error', { max: limits.fileLines, skipBlankLines: true, skipComments: true }],
    'max-lines-per-function': [
      'error',
      { max: limits.functionLines, skipBlankLines: true, skipComments: true },
    ],
    'max-statements': ['error', limits.statementsPerFunction],
    'max-nested-callbacks': ['error', limits.nestedCallbacks],
    ...(limits.cyclomaticComplexity === undefined
      ? {}
      : {
          complexity: ['error', limits.cyclomaticComplexity],
          'max-depth': ['error', limits.nestedBlockDepth],
          'max-params': ['error', limits.parameters],
          'sonarjs/cognitive-complexity': ['error', limits.cognitiveComplexity],
        }),
  };
}

/**
 * Every size and complexity rule from `sizeRules`, switched off, for the SDK runtime trees.
 *
 * @returns {Record<string, 'off'>} an ESLint rules object
 */
function sizeRulesOff() {
  return Object.fromEntries(Object.keys(sizeRules(budget)).map((rule) => [rule, 'off']));
}

/**
 * Rules that push towards less code rather than more. Every one of these has a single
 * mechanical answer, so an agent hitting it is told what to write instead of left to guess.
 *
 * @returns {Record<string, unknown>} an ESLint rules object
 */
function simplicityRules() {
  return {
    // Prefer the shorter form the language already gives you.
    '@typescript-eslint/prefer-optional-chain': 'error',
    '@typescript-eslint/prefer-nullish-coalescing': 'error',
    '@typescript-eslint/prefer-string-starts-ends-with': 'error',
    '@typescript-eslint/prefer-includes': 'error',
    'prefer-const': 'error',
    'prefer-template': 'error',
    'object-shorthand': ['error', 'always'],
    'no-else-return': ['error', { allowElseIf: false }],
    'no-lonely-if': 'error',
    'no-useless-return': 'error',
    'no-unneeded-ternary': 'error',

    // Dead weight. Each of these is code that reads as if it does something and does not.
    '@typescript-eslint/no-unnecessary-condition': 'error',
    '@typescript-eslint/no-unnecessary-type-assertion': 'error',
    '@typescript-eslint/no-useless-constructor': 'error',
    'no-useless-rename': 'error',
    'no-duplicate-imports': 'error',

    // Duplication, which is P8's whole subject. Extracted, not copied.
    'sonarjs/no-identical-functions': 'error',
    'sonarjs/no-collapsible-if': 'error',
    'sonarjs/no-redundant-jump': 'error',
    'sonarjs/prefer-immediate-return': 'error',
    'sonarjs/no-inverted-boolean-check': 'error',
    'sonarjs/no-redundant-boolean': 'error',
    'sonarjs/no-small-switch': 'error',
  };
}

/**
 * The two ways generator code may not read its environment: `process.env` directly, and
 * `process.stdout` / `process.stderr` directly. Kept as separate entries because each has its own
 * exemption below.
 */
const processEnvRestriction = {
  object: 'process',
  property: 'env',
  message:
    'Read configuration through EnvService, never process.env directly (packages/core/src/schemas/env.schema.ts).',
};
const processStreamRestrictions = ['stdout', 'stderr'].map((property) => ({
  object: 'process',
  property,
  message:
    'Diagnostics are data and one reporter renders them (P6). Write through the reporter, not process streams.',
}));

/**
 * What `@stainlex/status` and `@stainlex/status-server` may not load (F50, design part 1 §3). Both run on Workers too, so
 * a Node built-in belongs in an adapter; and the page must be writable without the admin, so the first never loads the
 * second.
 */
const nodeImportRestriction = {
  regex: '^node:',
  message:
    'The status packages also run on Workers. Put the Node built-in in an adapter in packages/status-runners.',
};
const statusServerImportRestriction = {
  regex: String.raw`\bstatus-server\b`,
  message:
    'Writing the status page must work without a server, so status never loads status-server.',
};

/**
 * Who may hold the status database itself (F50, design part 1 §4.2): the services that keep the rule for every write, and
 * the wiring that gives them to the others as an `IStatusStore`. A service that needs one of its own, such as the
 * backup's, is added here, where a reviewer sees it.
 */
const statusDatabaseHolders = [
  'packages/status/src/index.ts',
  'packages/status/src/status-store.module.ts',
  'packages/status/src/interfaces/i-status-module.ts',
  'packages/status/src/services/assert-schema-not-newer.function.ts',
  'packages/status/src/services/content-write.service.ts',
  'packages/status/src/services/outside-write.service.ts',
  'packages/status/src/services/read-schema-version.function.ts',
  'packages/status/src/services/schema-step.service.ts',
];
const statusDatabaseMessage =
  'Read and write through IStatusStore: page content goes through its contentWrites, so that no change is lost or unlogged.';
const statusDatabasePortRestriction = {
  regex: String.raw`\bstatus-database\.port\b`,
  message: statusDatabaseMessage,
};
/** Text from outside becomes markup in one place, where a reviewer sees it (F50, design part 3 §15). */
const trustedRenderers = [
  'packages/status/src/services/incident-markdown.service.ts',
  // The header and the footer that a team writes in HTML (F50, D263).
  'packages/status/src/services/custom-html.service.ts',
];
const trustedMarkupRestriction = {
  regex: String.raw`\bsafe-html\.function\b`,
  importNames: ['trustRenderedMarkup'],
  message: `Only ${trustedRenderers.join(' and ')} may call their own output safe. Use safeHtml, which escapes.`,
};
const statusDatabaseNameRestriction = {
  regex: '^@stainlex/status$',
  importNames: ['IStatusDatabase'],
  message: statusDatabaseMessage,
};

/** What a value is called that is somebody's address: an email address, or the IP address of a client. */
const addressNamePattern = '/e-?mail|address|recipient|^(?:to|cc|bcc|replyTo|subscriber)$/i';

/**
 * Keeps addresses out of the log (F50, design part 3 §17). A log line is a `LogLine`, which only the tag `logLine` makes,
 * so what is put into one is all there is to look at.
 */
const addressLogRestriction = {
  selector: [
    'TaggedTemplateExpression[tag.name="logLine"]',
    'CallExpression[callee.name="reportFailure"]',
    'CallExpression[callee.property.name="reportFailure"]',
  ]
    .map((call) => `${call} Identifier[name=${addressNamePattern}]`)
    .join(', '),
  message: 'No address may reach the log. Name a person by their id.',
};

/**
 * Refuses modules by name, imported or exported from (`no-restricted-imports`) and loaded with `import()`, which that
 * rule does not see (`no-restricted-syntax`). A restriction of single names is about types, which `import()` cannot load.
 *
 * @param {Array<{ regex: string, message: string, importNames?: string[] }>} restrictions what to refuse, and why
 * @param {Array<{ selector: string, message: string }>} syntaxRestrictions what else to refuse, because a later block
 *   that sets `no-restricted-syntax` replaces an earlier one
 * @returns {Record<string, unknown>} an ESLint rules object
 */
function importRestrictionRules(restrictions, syntaxRestrictions = [addressLogRestriction]) {
  return {
    'no-restricted-imports': ['error', { patterns: restrictions }],
    'no-restricted-syntax': [
      'error',
      ...restrictions
        .filter(({ importNames }) => importNames === undefined)
        .map(({ regex, message }) => ({
          selector: `ImportExpression > Literal[value=/${regex}/]`,
          message,
        })),
      ...syntaxRestrictions,
    ],
  };
}

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      // Agent tooling and, in particular, git worktrees checked out beneath it. A nested worktree is
      // a second checkout of this repository, so without this every file in it is linted twice.
      '.claude/**',
      '.superpowers/**',
      // Deliberately misplaced or leaking inputs for the harness checkers' own specs.
      'test/fixtures/**',
      // Scratch copies of fixtures, and the SDKs built from them, made by the end-to-end suite. Normally
      // removed after each run; ignored so an interrupted run cannot fail the lint.
      'test/e2e/.tmp/**',
      // The parity check's scratch builds (generated SDKs) and its fetched spec, for the same reason.
      'test/parity/.tmp/**',
      'test/parity/.cache/**',
      // The large-spec benchmark's scratch projects (generated SDKs) and its fetched spec.
      'test/benchmark/.tmp/**',
      'test/benchmark/.cache/**',
      // The offline seed caches (`pnpm seed:go`, `pnpm seed:python`): third-party toolchains and modules, not ours.
      '.cache/**',
      // The pinned reference SDKs fetched by `pnpm reference:fetch` (D97): third-party sources, not ours.
      'test/reference/.cache/**',
      // The conformance fixtures' SDKs, built by the pipeline on every conformance run (D78).
      'packages/conformance/.fixtures/**',
      // Prose and the wiki's Python scripts are not ESLint's.
      'wiki/**',
    ],
  },

  eslint.configs.recommended,

  // -------------------------------------------------------------------------
  // Generator source — the strict tier: every package, app and TypeScript tool.
  //
  // Type-aware linting, which is what makes the rules below possible at all: nullish, boolean
  // and exhaustiveness checks all need the type checker. `projectService` resolves each file to
  // its own tsconfig, which is how this works across a workspace.
  // -------------------------------------------------------------------------
  {
    files: [
      'apps/**/*.ts',
      'packages/**/*.ts',
      // CommonJS templates of the generated MCP server (M9 task 747).
      'packages/targets/typescript/runtime/mcp-server/**/*.cts',
      'tools/**/*.ts',
      'test/**/*.ts',
      // Test helpers shared across packages, written as `.mts` so every package can import them.
      'test/**/*.mts',
      'vitest.config.ts',
    ],
    extends: [tseslint.configs.recommendedTypeChecked, tseslint.configs.stylisticTypeChecked],
    plugins: { sonarjs },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node },
    },
    rules: {
      ...sizeRules(budget),
      ...simplicityRules(),

      // A shape crossing a boundary gets an I-prefixed interface in a types file. `unknown`
      // narrowed immediately — a catch clause, parsed YAML awaiting Ajv — is the one legitimate
      // use, which is why `any` is the error and `unknown` is left to review.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',

      // Every interface is `IPascalCase`; every enum is `PascalCase`. Enforced rather than
      // reviewed, because it is the naming rule most often forgotten in a hurry.
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'interface', format: ['PascalCase'], prefix: ['I'] },
        { selector: 'enum', format: ['PascalCase'] },
        { selector: 'typeAlias', format: ['PascalCase'] },
      ],

      '@typescript-eslint/explicit-function-return-type': [
        'error',
        { allowExpressions: false, allowTypedFunctionExpressions: true },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', disallowTypeAnnotations: true },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],

      // Async correctness. A floating promise is a silently swallowed failure, which P6
      // prohibits outright.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/require-await': 'error',
      'no-return-await': 'off',
      '@typescript-eslint/return-await': ['error', 'in-try-catch'],

      // `if (someString)` and `if (someNumber)` are the two most common sources of a bug that
      // only appears on an empty string or a zero. Say what you mean.
      '@typescript-eslint/strict-boolean-expressions': [
        'error',
        { allowString: false, allowNumber: false, allowNullableObject: true },
      ],

      // Adding an enum member should break every switch that has to handle it.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',

      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/array-type': ['error', { default: 'array-simple' }],
      '@typescript-eslint/member-ordering': [
        'error',
        {
          default: [
            'static-field',
            'instance-field',
            'constructor',
            'static-method',
            'instance-method',
          ],
        },
      ],

      eqeqeq: ['error', 'always'],
      curly: ['error', 'all'],
      'no-template-curly-in-string': 'error',
      'no-param-reassign': 'error',

      // Diagnostics are data, and one reporter renders them (P6). A stray console.log or direct
      // stream write is output no `--format` flag can control.
      'no-console': 'error',

      // Configuration reaches services through EnvService, the only reader of the process
      // environment. A direct read bypasses validation and coercion, and is how a hardcoded
      // `?? 'dev-secret'` gets in.
      'no-restricted-properties': ['error', processEnvRestriction, ...processStreamRestrictions],
    },
  },

  // The CLI's reporter and the action's are the places that render diagnostics, so output belongs there.
  {
    files: ['apps/cli/src/services/*reporter*.ts', 'apps/action/src/services/*reporter*.ts'],
    rules: {
      'no-console': 'off',
      'no-restricted-properties': ['error', processEnvRestriction],
    },
  },

  // The process's own stdout and stderr as the reporter's output streams (M11 task 841): the reporter writes through
  // them at a shell and through buffers in a nested run, so the streams it writes to are named in this one file.
  {
    files: ['apps/cli/src/constants/process-output-streams.constant.ts'],
    rules: { 'no-restricted-properties': ['error', processEnvRestriction] },
  },

  // A Worker has no reporter: the Workers runner's one anomaly line (a held run lease or a failed run, which no Slack
  // card reports) goes to the Worker's logs through `console.error`, and nothing else prints.
  {
    files: ['packages/monitor-runners/src/services/cloudflare-workers.handler-factory.ts'],
    rules: { 'no-console': ['error', { allow: ['error'] }] },
  },

  // `pnpm parity:fetch`, `pnpm reference:fetch` and `pnpm reference:pack` run under plain Node, outside any
  // reporter, and print which files they stored.
  {
    files: [
      'test/parity/fetch-spec.ts',
      'test/reference/fetch-reference.ts',
      'test/reference/pack-reference-sources.ts',
      'test/benchmark/fetch-benchmark-spec.ts',
      'test/benchmark/run-benchmark.ts',
    ],
    rules: { 'no-console': 'off' },
  },

  // The files that legitimately read the process environment: the schema that validates it, the
  // EnvService that hands it out typed, and the Lambda runner's IRunnerEnvironment, which hands the
  // function's variables to the monitor run (M16 design §5.3; core is not in that runtime).
  {
    files: [
      'packages/core/src/schemas/env.schema.ts',
      'packages/core/src/services/env.service.ts',
      'packages/monitor-runners/src/services/process.runner-environment.ts',
    ],
    rules: { 'no-restricted-properties': ['error', ...processStreamRestrictions] },
  },

  // The surface specs' process runner stands in for core's ChildProcessService (surface cannot import
  // core), which adds a request's variables on top of the process environment, so it reads it too.
  {
    files: ['packages/surface/src/services/recording-process-runner.spec-support.ts'],
    rules: { 'no-restricted-properties': ['error', ...processStreamRestrictions] },
  },

  // The wire recording specs' process runner stands in for core's ChildProcessService in the same way
  // (migrate cannot import core), and their venv set-up hands uv the process environment as the
  // Python process specs do.
  {
    files: ['packages/migrate/src/services/wire-recording.spec-support.ts'],
    rules: { 'no-restricted-properties': ['error', ...processStreamRestrictions] },
  },

  // The status packages' layers (F50, task 1720). Specs and their support run on Node only, so they may use its built-ins.
  {
    files: ['packages/status/src/**/*.ts'],
    rules: importRestrictionRules([
      nodeImportRestriction,
      statusServerImportRestriction,
      statusDatabasePortRestriction,
      trustedMarkupRestriction,
    ]),
  },
  {
    files: statusDatabaseHolders,
    rules: importRestrictionRules([
      nodeImportRestriction,
      statusServerImportRestriction,
      trustedMarkupRestriction,
    ]),
  },
  {
    files: trustedRenderers,
    rules: importRestrictionRules([
      nodeImportRestriction,
      statusServerImportRestriction,
      statusDatabasePortRestriction,
    ]),
  },
  {
    files: ['packages/status/src/**/*.{spec,spec-support}.ts'],
    rules: importRestrictionRules([statusServerImportRestriction], []),
  },
  {
    files: ['packages/status-server/src/**/*.ts'],
    ignores: ['**/*.{spec,spec-support}.ts'],
    rules: importRestrictionRules([nodeImportRestriction, statusDatabaseNameRestriction]),
  },
  {
    files: ['packages/status-runners/src/**/*.ts'],
    ignores: ['**/*.{spec,spec-support}.ts'],
    rules: { 'no-restricted-syntax': ['error', addressLogRestriction] },
  },

  // The scripts of the status page and of its admin run in a browser (F50, tasks 1737 and 1750): their globals are the
  // browser's, and Node's are not there. `src/browser/tsconfig.json` says the same to the type checker.
  {
    files: ['packages/status/src/browser/**/*.ts', 'packages/status-server/src/browser/**/*.ts'],
    languageOptions: {
      globals: {
        ...Object.fromEntries(Object.keys(globals.node).map((name) => [name, 'off'])),
        ...globals.browser,
      },
    },
  },

  // SDK runtime files — see code-conventions-v1.md §0. They ship verbatim into customers' SDKs and
  // follow the shape of Stainless's published SDKs, so renaming `ClientOptions` to `IClientOptions`
  // or splitting `core/` to meet a file cap would break a public surface. Correctness stays on:
  // every `no-unsafe-*`, `no-floating-promises` and `strict-boolean-expressions` rule above still
  // applies here, because those protect the SDK's users rather than our taste. Must sit after the
  // strict tier, because a flat config's later entry is the one that wins.
  {
    // The monitor's `sandbox/` scripts (F48 task 905) run inside the Deno sandbox and follow the same block.
    files: ['packages/targets/*/runtime/**/*.ts', 'packages/monitor/sandbox/**/*.ts'],
    rules: {
      '@typescript-eslint/naming-convention': 'off',
      ...sizeRulesOff(),
      // Stainless SDKs declare object shapes such as `RequestOptions` with `type X = { … }`, and a
      // type alias cannot be swapped for an interface without changing how users can extend or merge
      // it, so the public declaration form is kept as published.
      '@typescript-eslint/consistent-type-definitions': 'off',
    },
  },

  // The TypeScript runtime types a few signatures with `Object` and `any`: `APIError`'s body,
  // `makeStatusError`, the rejection reason of `then` and `catch`, and `getAPIList`'s page
  // constructor (`new (...args: any[])`), which a typed page body needs. Each is a signature the
  // SDK's users see and subclass, so it is written as published. Scoped to this one runtime tree, so
  // no other target inherits it. `any` is never a value here: every `no-unsafe-*` rule stays on.
  {
    files: ['packages/targets/typescript/runtime/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-wrapper-object-types': 'off',
    },
  },

  // The MCP server's templates import packages of the generated server (`mcpServerDependencies`), which are
  // never in this repository's lockfile (stack decisions v8, S21), so they cannot be type-checked here. The
  // skeleton e2e suite type-checks them where those packages are installed (`mcp-skeleton.e2e.spec.ts`).
  {
    files: ['packages/targets/typescript/runtime/mcp-server/**/*.{ts,cts}'],
    extends: [tseslint.configs.disableTypeChecked],
    // stdout carries the MCP protocol, so the server reports on stderr, through `console.error`.
    // It reads its own `MCP_SERVER_` variables, as any program does; EnvService is stainlex's, not the server's.
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'no-restricted-properties': ['error', ...processStreamRestrictions],
    },
  },

  // The MCP conformance driver is a program of its own beside a generated server: it hands the environment it was
  // started with, which is its scenario's, on to that server, and its start probe reports on the server's stderr.
  {
    files: ['packages/targets/typescript/conformance/mcp/*.ts'],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'no-restricted-properties': ['error', ...processStreamRestrictions],
    },
  },

  // The client's override hooks (`prepareOptions`, `prepareRequest`, `validateHeaders`) do nothing
  // until a subclass overrides them, and their parameter names are part of the published declarations
  // (AN 0.85.0 `client.ts:453,558,566`), so an unused parameter keeps its name. ESLint scopes a rule by
  // file, not by method, so this sits on the one file that declares them, the client base template.
  {
    files: ['packages/targets/typescript/runtime/src/client-base.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_' }],
    },
  },

  // The runtime's `tests/` ship as the SDK's own unit tests, which set and read environment variables
  // the way a user's code does (as the reference SDK's own tests do), so they read `process.env` where generator code may not.
  {
    files: ['packages/targets/*/runtime/tests/**/*.ts'],
    rules: { 'no-restricted-properties': ['error', ...processStreamRestrictions] },
  },

  // Specs, both spellings of a test directory. A describe block is a scenario, and nesting is how a
  // scenario reads, so the structural caps that would punish one are off. The parity check's runner
  // and manifest are test code too, so they take the same test budget as the end-to-end suite.
  {
    files: ['**/*.spec.ts', 'test/e2e/**/*.ts', 'test/parity/**/*.ts'],
    rules: {
      ...sizeRules(testBudget),
      complexity: 'off',
      'max-depth': 'off',
    },
  },

  // Tooling that runs on Node before any bundler: config files and the repository scripts.
  // These print to a terminal, so `no-console` is their interface rather than a slip.
  {
    files: [
      '**/*.config.js',
      '**/*.cjs',
      'tools/**/*.{js,mjs}',
      // The action's bundle and metadata scripts, run by its `pnpm build`.
      'apps/action/tools/*.mjs',
      // The CLI's bundle script, run by its `pnpm bundle`.
      'apps/cli/tools/*.mjs',
      // The monitor runners' runtime build, run by its `pnpm build`.
      'packages/monitor-runners/tools/*.mjs',
      // The scripts of the status page and its admin, made into constants by `pnpm --filter @stainlex/status page-script`.
      'packages/status/tools/*.mjs',
      'eslint.config.mjs',
    ],
    languageOptions: { globals: { ...globals.node } },
    rules: { 'no-console': 'off', 'max-lines': 'off' },
  },

  // The wiki server predates the workspace and is plain CommonJS.
  {
    files: ['tools/**/*.js', '**/*.config.js'],
    languageOptions: { sourceType: 'commonjs' },
  },

  // Switches off every rule Prettier already decides. Must stay last: it only removes rules, and
  // anything after it could reintroduce a formatting rule that fights the formatter.
  prettierConfig,

  // An `eslint-disable` that suppresses nothing is itself an error, so a stale one cannot sit in
  // the codebase pretending a rule was ever a problem.
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
);

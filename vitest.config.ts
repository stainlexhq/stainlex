import { configDefaults, defineConfig } from 'vitest/config';

/**
 * The specs that start a real process through `ChildProcessService` (`run` or `launch`), Prism among
 * them, and then wait on it against a clock: a readiness limit, a command time limit, a kill grace.
 * Specs that only `spawnSync` tsc for its output stay in `unit`: they are the CPU load, not its victims.
 * Declared once: the `unit-process` project runs exactly these, and `unit` leaves them out. Code
 * conventions §6 (amendment of 2026-11-06) says when a spec belongs here.
 */
const processSpecs = [
  'packages/core/src/services/child-process.service.spec.ts',
  'packages/core/src/services/child-process.spawn-refusal.spec.ts',
  'packages/core/src/services/check-command-runner.service.spec.ts',
  'packages/core/src/services/check-workspace.process.spec.ts',
  'packages/core/src/services/child-process.driver-runner.spec.ts',
  'packages/core/src/services/driver-compile.acceptance.spec.ts',
  'packages/core/src/services/prism-launch.acceptance.spec.ts',
  'packages/core/src/services/unused-broken-reference.process.spec.ts',
  'packages/core/src/services/conformance-runner.acceptance.spec.ts',
  'packages/core/src/services/integrated-tree-check.pyright.spec.ts',
  'packages/core/src/services/integrated-tree-check.go.spec.ts',
  'apps/cli/src/services/cli-program.service.spec.ts',
  'apps/cli/src/services/cli-program.monitor-serve.spec.ts',
  'apps/cli/src/services/cli-program.acceptance.spec.ts',
  'apps/cli/src/services/cli-program.diff.spec.ts',
  'apps/cli/src/services/cli-program.docs.spec.ts',
  'apps/cli/src/services/cli-program.release.spec.ts',
  'apps/cli/src/services/offline-run.process.spec.ts',
  'apps/cli/src/services/release-shrinkwrap.install.spec.ts',
  'apps/cli/src/services/cli-program.adopt-push.spec.ts',
  'apps/cli/src/services/build-integrate.acceptance.spec.ts',
  'apps/cli/src/services/build-integrate.merge-config-branch.acceptance.spec.ts',
  'apps/action/src/services/build-mode.acceptance.spec.ts',
  'apps/action/src/services/merge-mode.acceptance.spec.ts',
  'apps/action/src/services/config-branch-runners.acceptance.spec.ts',
  'packages/targets/typescript/test/mcp-runner.spike.spec.ts',
  'packages/targets/typescript/test/mcp-code-gate.process.spec.ts',
  'packages/targets/typescript/test/mcp-code-tool.process.spec.ts',
  'packages/targets/typescript/test/mcp-code-worker.process.spec.ts',
  'packages/targets/python/src/services/python-generated-tests.process.spec.ts',
  'packages/core/src/services/target-check.cli.process.spec.ts',
  'packages/release/src/services/goreleaser-hooks.process.spec.ts',
  'packages/core/src/services/init-target.process.spec.ts',
  'packages/core/src/services/import-build-compare.process.spec.ts',
  'packages/core/src/services/target-check.go.process.spec.ts',
  'packages/core/src/services/target-check.python.process.spec.ts',
  'packages/core/src/services/skip-unsupported.process.spec.ts',
  'packages/core/src/services/snippet-type-check.process.spec.ts',
  'packages/core/src/services/integration.docs-scaffold.spec.ts',
  'packages/core/src/services/integration.github-org.spec.ts',
  'packages/core/src/services/integration.skip-unsupported.spec.ts',
  'test/support/registry-fakes.spec.ts',
  'test/support/go-publish-by-tag.spec.ts',
  'test/support/mcp-stdio-session.spec.ts',
  'apps/action/src/services/preview-mode.service.spec.ts',
  'apps/action/src/services/artefact-pack.service.spec.ts',
  'packages/migrate/src/services/wire-recording.service.spec.ts',
  'packages/migrate/src/services/parity-runner.service.spec.ts',
  'packages/migrate/src/services/parity-runner.baseline-compile.spec.ts',
  'packages/migrate/src/services/parity-runner.typescript.spec.ts',
  'packages/migrate/src/services/parity-runner.jest.spec.ts',
  'packages/migrate/src/services/parity-runner.skipped-tests.spec.ts',
  'packages/migrate/src/services/adopt.acceptance.spec.ts',
  'packages/monitor/src/services/deno.script-sandbox.spec.ts',
  'packages/monitor/src/services/deno.script-sandbox.security.spec.ts',
  'packages/monitor/src/services/deno.script-sandbox.lock.spec.ts',
  'packages/monitor/src/services/step-executor.script.spec.ts',
  'apps/cli/src/services/aws-lambda.deno.acceptance.spec.ts',
  'apps/cli/src/services/mcp.acceptance.spec.ts',
  'packages/postman/src/services/openapi-to-postman.collection-converter.process.spec.ts',
  'packages/status-runners/src/services/node-sqlite.status-database.process.spec.ts',
];

/**
 * Four projects, so `pnpm test`, `pnpm test:e2e` and `pnpm test:parity` select by name and never by
 * path.
 *
 * `unit` covers the repository's own tooling and every package and app, because a unit spec sits
 * beside its subject. `unit-process` holds {@link processSpecs}: `pnpm test` runs it with `unit`, in a
 * later group (`sequence.groupOrder`) and one file at a time in a single fork, so a Prism start or a
 * Jest run is never starved of CPU by the parallel unit files and its time limits hold (ledger issue
 * P-flake). `e2e` runs the CLI against fixtures from `test/e2e`, and is kept apart because
 * it is slower and needs a built CLI. It too runs one file at a time in a single fork: the M2a
 * conformance suite and the M2c runtime matrix both run the conformance scenarios, and every run
 * rebuilds the checkout's one `packages/conformance/.fixtures/` (D78), so two files at once delete
 * each other's compiled drivers mid-run. `parity` compares a real Stainless-generated SDK with the one
 * stainlex generates (D26). It needs a spec fetched once by `pnpm parity:fetch`, so it is not part of
 * `pnpm check`.
 */
export default defineConfig({
  // Packages export `./src/index.ts` under the `source` condition, so tests run against source with no
  // prior build (`ssr` is what Node-environment tests use). The same condition is `customConditions` in tsconfig.base.json.
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  test: {
    // The MCP SDK v2 client imports `eventsource`, whose `exports` has a `source` condition pointing at raw TypeScript.
    // Externalised, Node would load that `.ts` from node_modules under the `source` condition above and refuse it, so
    // both are inlined and Vite transforms them (M11 task 840, finding 5).
    server: { deps: { inline: [/@modelcontextprotocol/, 'eventsource'] } },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          // An acceptance spec compiles its generated SDK twice with tsc (SDK flags, then plain strict, R35),
          // which outlasts the 5 s default. 90 s, not 30 s: with several worktrees building and testing on one
          // machine (M2 parallel lanes), a 20 s compile measured 36 s; a hung test is still caught.
          testTimeout: 90_000,
          // A `beforeAll` that builds and imports a generated SDK does the same work, under the same load.
          hookTimeout: 90_000,
          include: [
            'tools/**/*.spec.ts',
            'test/support/**/*.spec.ts',
            'test/benchmark/**/*.spec.ts',
            'test/reference/**/*.spec.ts',
            'packages/**/src/**/*.spec.ts',
            'packages/targets/*/conformance/mcp/**/*.spec.ts',
            'packages/targets/*/conformance/mcp/**/*.spec.ts',
            'apps/**/src/**/*.spec.ts',
          ],
          // A build's output can hold copies of specs (the packed action does); Vitest 4 no longer skips these folders itself.
          exclude: [...configDefaults.exclude, '**/dist/**', '**/.cache/**', ...processSpecs],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-process',
          // The same default limit as `unit`, which these specs were written against.
          testTimeout: 30_000,
          include: processSpecs,
          // After every `unit` file has finished, then one file at a time.
          sequence: { groupOrder: 1 },
          pool: 'forks',
          maxWorkers: 1,
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['test/e2e/**/*.spec.ts'],
          // The suite's scratch copies (fixtures and the SDKs built from them) are never specs.
          exclude: [...configDefaults.exclude, 'test/e2e/.tmp/**'],
          // An `afterAll` that deletes an installed CLI's whole tree outlasts the 10 s default on a Windows runner.
          hookTimeout: 90_000,
          // One file at a time: the suites that run conformance share its built fixtures.
          pool: 'forks',
          maxWorkers: 1,
        },
      },
      {
        extends: true,
        test: {
          name: 'parity',
          include: ['test/parity/**/*.spec.ts'],
          // The fetched spec and the scratch builds (with the SDKs written into them) are never specs.
          exclude: [...configDefaults.exclude, 'test/parity/.tmp/**', 'test/parity/.cache/**'],
        },
      },
    ],
  },
});

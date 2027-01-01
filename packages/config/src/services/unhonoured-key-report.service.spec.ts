import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { honouredKeys } from '../constants/honoured-keys.constant.js';
import { keyOwnership } from '../constants/key-ownership.constant.js';
import { publishedSpecKeys } from '../constants/published-spec-keys.constant.js';
import type { INotYetHonouredOutcome } from '../interfaces/i-not-yet-honoured-outcome.js';
import { KeyOwnershipRegistryService } from './key-ownership-registry.service.js';
import { KeyPathService } from './key-path.service.js';
import { UnhonouredKeyReportService } from './unhonoured-key-report.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/', import.meta.url),
);
const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);

/**
 * Loads a fixture and reports its unhonoured and undocumented keys.
 *
 * @param fixtureName - file name under `test/fixtures/config/`.
 * @param enabledTargets - the targets the config enables.
 * @param shippedTargets - the targets with a writer.
 * @returns the diagnostics, in output order.
 */
function reportFixture(
  fixtureName: string,
  enabledTargets: readonly string[] = ['typescript'],
  shippedTargets: readonly string[] = ['typescript'],
): readonly IDiagnostic[] {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, fixtureName),
    collector,
  );
  configModule.unhonouredKeyReportService.report({
    document,
    enabledTargets,
    shippedTargets,
    collector,
  });
  return collector.list();
}

/** Summarises diagnostics as `[code, severity, keyPath]`, for assertions about which keys fired. */
function summarise(diagnostics: readonly IDiagnostic[]): Array<Array<string | undefined>> {
  return diagnostics.map((diagnostic) => [
    diagnostic.code,
    diagnostic.severity,
    diagnostic.location.config?.keyPath,
  ]);
}

describe('UnhonouredKeyReportService', () => {
  it('f2-acceptance-3: client_setings raises one Config/UndocumentedKey warning at its line suggesting client_settings', () => {
    const fixtureName = 'misspelled-client-settings.yml';

    expect(reportFixture(fixtureName)).toEqual([
      {
        code: 'Config/UndocumentedKey',
        severity: DiagnosticSeverity.warning,
        message: 'client_setings is not a documented Stainless config key.',
        location: {
          spec: null,
          config: {
            file: join(fixtureDirectory, fixtureName),
            line: 3,
            column: 1,
            keyPath: 'client_setings',
          },
          surface: null,
        },
        target: null,
        fix: 'Did you mean client_settings?',
      },
    ]);
  });

  it('targets.typscript raises Config/UndocumentedKey as an error', () => {
    const [diagnostic, ...others] = reportFixture('misspelled-target.yml');

    expect(others).toEqual([]);
    expect(diagnostic).toMatchObject({
      code: 'Config/UndocumentedKey',
      severity: DiagnosticSeverity.error,
      location: { config: { line: 4, column: 3, keyPath: 'targets.typscript' } },
      target: 'typscript',
      fix: 'Did you mean targets.typescript?',
    });
  });

  it('honours a list of pagination schemes with their fragments (F13), and still reports an undocumented scheme key', () => {
    expect(summarise(reportFixture('pagination.yml'))).toEqual([
      ['Config/UndocumentedKey', DiagnosticSeverity.warning, 'pagination[0].page_size'],
    ]);
  });

  it('honours the single-scheme form of pagination the same way (F13)', () => {
    expect(summarise(reportFixture('pagination-single.yml'))).toEqual([
      ['Config/UndocumentedKey', DiagnosticSeverity.warning, 'pagination.page_size'],
    ]);
  });

  it('targets.kotlin raises Config/NotYetHonoured warning naming F25 and phase 5 in its detail only', () => {
    const [diagnostic, ...others] = reportFixture('kotlin-target.yml', ['typescript', 'kotlin']);

    expect(others).toEqual([]);
    expect(diagnostic).toMatchObject({
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.warning,
      location: { config: { line: 6, column: 3, keyPath: 'targets.kotlin' } },
      target: 'kotlin',
    });
    expect(diagnostic?.message).toMatch(/^targets\.kotlin is not honoured yet; /);
    expect(diagnostic?.message).not.toMatch(/F25|phase/);
    expect(diagnostic?.detail).toBe('Owner: F25, phase 5.');
  });

  it('an enabled target without a writer raises its Warning, and a typo inside it raises Config/UndocumentedKey with a suggestion (F20)', () => {
    const diagnostics = reportFixture('python-enabled-unknown-key.yml', ['typescript', 'python']);

    expect(summarise(diagnostics)).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.warning, 'targets.python'],
      ['Config/UndocumentedKey', DiagnosticSeverity.warning, 'targets.python.optoins'],
    ]);
    expect(diagnostics[1]?.fix).toBe('Did you mean targets.python.options?');
  });

  it('a valid inner key of an enabled target without a writer raises nothing beyond the target Warning (F20)', () => {
    expect(
      summarise(reportFixture('python-enabled-valid-key.yml', ['typescript', 'python'])),
    ).toEqual([['Config/NotYetHonoured', DiagnosticSeverity.warning, 'targets.python']]);
  });

  it('a typo in a Go option still raises Config/UndocumentedKey beside the typed options (F23, task 320)', () => {
    const diagnostics = reportFixture('go-enabled-unknown-option.yml', ['typescript', 'go']);

    expect(summarise(diagnostics)).toContainEqual([
      'Config/UndocumentedKey',
      DiagnosticSeverity.warning,
      'targets.go.options.client_nam',
    ]);
    expect(diagnostics.find(({ code }) => code === 'Config/UndocumentedKey')?.fix).toBe(
      'Did you mean targets.go.options.client_name?',
    );
  });

  it('warns on targets.go.enable_v2 with a fix', () => {
    const diagnostics = reportFixture('go-enabled-misplaced-enable-v2.yml', ['typescript', 'go']);

    expect(summarise(diagnostics)).toContainEqual([
      'Config/UndocumentedKey',
      DiagnosticSeverity.warning,
      'targets.go.enable_v2',
    ]);
    expect(diagnostics.find(({ code }) => code === 'Config/UndocumentedKey')?.fix).toBe(
      'Did you mean targets.go.options.enable_v2?',
    );
  });

  it('honours every key the CLI target reads (F30, F39, M10 task 825)', () => {
    expect(summarise(reportFixture('cli-every-key.yml', ['go', 'cli'], ['go', 'cli']))).toEqual([]);
  });

  it('targets.python.skip true raises no target Warning', () => {
    expect(reportFixture('python-skipped.yml', ['typescript'])).toEqual([]);
  });

  it('a skipped target without a writer still has its unknown keys reported, and nothing else', () => {
    expect(summarise(reportFixture('python-skipped-unknown-key.yml', ['typescript']))).toEqual([
      ['Config/UndocumentedKey', DiagnosticSeverity.warning, 'targets.python.optoins'],
    ]);
  });

  it('terraform without go raises TargetDependencyMissing at targets.terraform', () => {
    const missing = reportFixture('terraform-without-go.yml', ['typescript', 'terraform']).filter(
      (diagnostic) => diagnostic.code === 'Config/TargetDependencyMissing',
    );

    expect(summarise(missing)).toEqual([
      ['Config/TargetDependencyMissing', DiagnosticSeverity.error, 'targets.terraform'],
    ]);
    expect(missing[0]?.message).toContain('go');
    expect(missing[0]?.target).toBe('terraform');
  });

  it('terraform with go skipped raises it too', () => {
    const missing = reportFixture('terraform-go-skipped.yml', ['typescript', 'terraform']).filter(
      (diagnostic) => diagnostic.code === 'Config/TargetDependencyMissing',
    );

    expect(summarise(missing)).toEqual([
      ['Config/TargetDependencyMissing', DiagnosticSeverity.error, 'targets.terraform'],
    ]);
  });

  it('client_settings.response_headers raises Config/NotYetHonoured warning', () => {
    expect(summarise(reportFixture('response-headers.yml'))).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.warning, 'client_settings.response_headers'],
    ]);
  });

  it('only the README keys no writer renders yet raise Config/NotYetHonoured: a slot key it does not read and example_types (F34, tasks 132, 133a and 233)', () => {
    expect(summarise(reportFixture('readme-carried-keys.yml'))).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'readme.example_requests.retries.assign_to',
      ],
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'readme.example_types'],
    ]);
  });

  it('the five keys raise no Config/NotYetHonoured: default_client_name, default_env_prefix and an option description, example and default (F10)', () => {
    expect(reportFixture('client-keys.yml')).toEqual([]);
  });

  it('default_headers, its header names and the four send_* option keys raise nothing (F10, M2a task 26)', () => {
    expect(reportFixture('client-transports.yml')).toEqual([]);
  });

  it('resources.*.default_request_options.headers and its header names raise nothing, on a resource and a sub-resource (F10, M2a task 27)', () => {
    expect(reportFixture('resource-headers.yml')).toEqual([]);
  });

  it("default_timeout, default_retries and a method's default_request_options raise nothing, on a resource and a sub-resource (F12, M2a task 28)", () => {
    expect(reportFixture('request-defaults.yml')).toEqual([]);
  });

  it('client_settings.idempotency and its header raise nothing (F12, M2a task 29)', () => {
    expect(reportFixture('idempotency.yml')).toEqual([]);
  });

  it('client_settings.omit_stainless_headers raises nothing (F18, M2a task 32)', () => {
    expect(reportFixture('omit-stainless-headers.yml')).toEqual([]);
  });

  it('targets.typescript.options.browser with its state, message and header names raises nothing (F21, M2c task 117)', () => {
    expect(reportFixture('browser-guard.yml')).toEqual([]);
  });

  it('targets.node.options.browser with its state, message and header names raises nothing, as its typescript twin (F21, M2c tasks 103 and 117, OD-53)', () => {
    expect(reportFixture('browser-guard-node.yml', ['node'])).toEqual([]);
  });

  it('every key under targets.node gets exactly the finding its targets.typescript twin gets, an undocumented one included (OD-53)', () => {
    const nodeFindings = summarise(reportFixture('node-twin-keys.yml', ['node'])).map((finding) =>
      finding.map((part) => part?.replace('targets.node', 'targets.typescript')),
    );

    expect(nodeFindings).toEqual(summarise(reportFixture('typescript-twin-keys.yml')));
    expect(nodeFindings.length).toBeGreaterThan(0);
  });

  it('the F35 test keys raise nothing, the per-language skip_test_reason and required_in_tests included (M2c tasks 121, 122)', () => {
    expect(summarise(reportFixture('tests-and-mock-server.yml'))).toEqual([]);
  });

  it('raises nothing for a config of honoured keys only, dotted map names included', () => {
    expect(reportFixture('honoured-only.yml')).toEqual([]);
  });

  it('honours object-form method type and endpoint (F6), and reports keys of an unshipped target and unknown target options', () => {
    expect(summarise(reportFixture('mixed-unhonoured.yml'))).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.warning, 'resources.accounts.terraform'],
      [
        'Config/UndocumentedKey',
        DiagnosticSeverity.warning,
        'targets.typescript.options.bogus_option',
      ],
    ]);
  });

  it('resources.*.methods.*.streaming.synthesize_event_and_data_properties gets the D22 warning tier', () => {
    expect(summarise(reportFixture('streaming-synthesize.yml'))).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.warning,
        'resources.chat.methods.stream.streaming.synthesize_event_and_data_properties',
      ],
    ]);
  });

  /**
   * Reports a fixture whose enabled targets include ones without a writer.
   *
   * @param fixtureName - file name under `test/fixtures/config/`.
   * @param enabledTargets - the targets the config enables.
   * @param targetsWithWriter - the targets with a shipped writer; all the enabled ones by default.
   * @returns the diagnostics, in output order.
   */
  function reportTargets(
    fixtureName: string,
    enabledTargets: readonly string[],
    targetsWithWriter: readonly string[] = enabledTargets,
  ): readonly IDiagnostic[] {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(
      join(fixtureDirectory, fixtureName),
      collector,
    );
    configModule.unhonouredKeyReportService.report({
      document,
      enabledTargets,
      shippedTargets: targetsWithWriter,
      collector,
    });
    return collector.list();
  }

  it('reports Docs/OpenApiTargetMissing with the lines to add', () => {
    const generatedTargets = ['typescript', 'python', 'go'];
    const report = reportTargets('code-samples.yml', generatedTargets);

    expect(summarise(report)).toEqual([
      ['Docs/OpenApiTargetMissing', DiagnosticSeverity.note, 'openapi.code_samples'],
      ['Docs/OpenApiTargetMissing', DiagnosticSeverity.note, 'openapi.code_sample_languages'],
    ]);
    expect(report[0]).toMatchObject({
      message:
        'openapi.code_samples changes the published OpenAPI spec, which only the openapi target writes, and that target is not enabled.',
      detail: 'Add to the config:\ntargets:\n  openapi: {}',
    });
    expect(summarise(reportTargets('code-samples-map.yml', generatedTargets))).toEqual([
      ['Docs/OpenApiTargetMissing', DiagnosticSeverity.note, 'openapi.code_samples'],
    ]);
  });

  it('honours openapi.code_samples and targets.openapi when the openapi target is generated', () => {
    expect(reportTargets('code-samples-openapi-target.yml', ['typescript', 'openapi'])).toEqual([]);
  });

  it('keeps openapi.code_samples a Note while the openapi target has no shipped writer', () => {
    const report = reportTargets(
      'code-samples-openapi-target.yml',
      ['typescript', 'openapi'],
      ['typescript'],
    );

    expect(summarise(report)).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.warning, 'targets.openapi'],
      ['Config/NotYetHonoured', DiagnosticSeverity.note, 'openapi.code_samples'],
      ['Config/NotYetHonoured', DiagnosticSeverity.note, 'openapi.code_sample_languages'],
    ]);
  });

  it('honours targets.docs with only the generic keys', () => {
    expect(reportTargets('docs-target.yml', ['typescript', 'docs'])).toEqual([]);
  });

  /** Every TypeScript key is honoured today, so the service is given the rules of a day when `publish.jsr` was not. */
  it('judges a targets.node key by the node target, not by Python', () => {
    const service = new UnhonouredKeyReportService(
      new KeyOwnershipRegistryService(keyOwnership, new KeyPathService()),
      new KeyPathService(),
      {
        honouredKeys: honouredKeys.filter((keyPath) => !keyPath.includes('.publish.jsr')),
        undocumentedEffectKeys: [],
        publishedSpecKeys,
        documentedDefaultKeys: new Map(),
      },
    );
    const report = (
      generatedTargets: readonly string[],
      selectedTargets?: readonly string[],
    ): readonly IDiagnostic[] => {
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const document = configModule.configLoaderService.load(
        join(fixtureDirectory, 'node-mcp-server.yml'),
        collector,
      );
      service.report({
        document,
        enabledTargets: generatedTargets,
        shippedTargets: ['typescript', 'python'],
        selectedTargets,
        collector,
      });
      return collector.list();
    };

    expect(summarise(report(['python']))).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.note, 'targets.node.publish.jsr'],
    ]);
    expect(report(['node', 'python'])).toEqual([
      expect.objectContaining({
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.error,
        message:
          'targets.node.publish.jsr is not honoured yet; it would change the typescript output, which must match Stainless.',
        target: 'node',
      }),
    ]);
    // `build --target python` builds Python alone: node is not generated in that run (R41).
    expect(summarise(report(['node', 'python'], ['python']))).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.note, 'targets.node.publish.jsr'],
    ]);
  });

  it("honours the vendored Honcho config's node mcp_server, enable_all_resources included (F31, D198)", () => {
    const report = (selectedTargets?: readonly string[]): readonly IDiagnostic[] => {
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const document = configModule.configLoaderService.load(
        fileURLToPath(
          new URL('../../../../test/fixtures/openapi/honcho/stainless.yml', import.meta.url),
        ),
        collector,
      );
      configModule.unhonouredKeyReportService.report({
        document,
        enabledTargets: ['node', 'python'],
        shippedTargets: ['typescript', 'python'],
        selectedTargets,
        collector,
      });
      return collector
        .list()
        .filter(({ message }) => message.startsWith('targets.node.options.mcp_server'));
    };

    expect(report(['python'])).toEqual([]);
    expect(report()).toEqual([]);
  });

  it('honours the streaming handlers and a method streaming block (F14), but not method_name (MB-7)', () => {
    const diagnostics = reportFixture('streaming.yml');

    expect(summarise(diagnostics)).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'resources.messages.methods.create.streaming.method_name',
      ],
    ]);
    expect(diagnostics[0]?.detail).toContain('F14');
  });

  it('raises nothing for the transform keys F5 honours, and still reports what it does not read', () => {
    expect(summarise(reportFixture('openapi-transforms.yml'))).toEqual([
      ['Config/UndocumentedKey', DiagnosticSeverity.warning, 'openapi.transforms[3].args.ref'],
      ['Docs/OpenApiTargetMissing', DiagnosticSeverity.note, 'openapi.code_samples'],
    ]);
  });

  it('reports an unknown argument under the deprecated openapi.transformations as under transforms', () => {
    expect(summarise(reportFixture('openapi-transformations-unknown-arg.yml'))).toEqual([
      [
        'Config/UndocumentedKey',
        DiagnosticSeverity.warning,
        'openapi.transformations[0].args.object',
      ],
    ]);
  });

  it('honours security_schemes.*.x-stainless-auth (F8) and the rest of the scheme entry (F11)', () => {
    expect(summarise(reportFixture('security-scheme-auth.yml'))).toEqual([]);
  });

  it('reports nothing for an empty document', () => {
    expect(reportFixture('empty.yml')).toEqual([]);
  });

  describe('isHonouredKey', () => {
    const { unhonouredKeyReportService } = configModule;

    it('is true for an honoured key, a container above one, and a node target key', () => {
      expect(unhonouredKeyReportService.isHonouredKey('organization.name')).toBe(true);
      expect(unhonouredKeyReportService.isHonouredKey('client_settings')).toBe(true);
      expect(unhonouredKeyReportService.isHonouredKey('targets.node.package_name')).toBe(true);
    });

    it('is true for organization.github_org, which files a bare production_repo (task 1374, F37)', () => {
      expect(unhonouredKeyReportService.isHonouredKey('organization.github_org')).toBe(true);
    });

    it('is false for a key that is documented but not built', () => {
      expect(unhonouredKeyReportService.isHonouredKey('targets.go.options.code_style')).toBe(false);
    });
  });

  it("reads the published-spec keys from F36's key-ownership row, which must exist (F36)", () => {
    expect(publishedSpecKeys).toEqual(expect.arrayContaining(['openapi.code_samples']));
  });

  describe('resolveExtensionTier', () => {
    const { unhonouredKeyReportService } = configModule;

    it('is a Note when the owner target is not enabled, a Warning when it has no writer, an Error when it is generated', () => {
      const tier = (enabled: readonly string[], generated: readonly string[]): string =>
        unhonouredKeyReportService.resolveExtensionTier('F29', enabled, generated, generated)
          .severity;

      expect(tier(['typescript'], ['typescript'])).toBe('note');
      expect(tier(['typescript', 'terraform'], ['typescript'])).toBe('warning');
      expect(tier(['terraform'], ['terraform'])).toBe('error');
    });

    it('is a Note when this run does not build the owner target (--target, R41, R44)', () => {
      const tier = (verdict: readonly string[]): INotYetHonouredOutcome =>
        unhonouredKeyReportService.resolveExtensionTier(
          'F23',
          ['go', 'python'],
          ['go', 'python'],
          verdict,
        );

      expect(tier(['python'])).toEqual({
        severity: 'note',
        reason: 'no target being generated depends on it',
      });
      expect(tier(['go', 'python'])).toEqual({
        severity: 'error',
        reason: 'it would change the go and python output, which must match Stainless',
      });
    });

    it('is judged by the generated targets alone for a feature that owns no target', () => {
      const tier = (generated: readonly string[]): string =>
        unhonouredKeyReportService.resolveExtensionTier('F7', ['typescript'], generated, generated)
          .severity;

      expect(tier(['typescript'])).toBe('error');
      expect(tier([])).toBe('note');
    });
  });
});

describe('UnhonouredKeyReportService targets.node (F21, M2c task 103)', () => {
  it('reads a targets.node key as its targets.typescript twin: publish.npm (F39, task 579), the edition and package_name raise nothing', () => {
    expect(summarise(reportFixture('node-target.yml'))).toEqual([]);
  });

  it('reads targets.node as typescript when the caller lists it under its own name', () => {
    expect(summarise(reportFixture('node-target.yml', ['node']))).toEqual([]);
  });
});

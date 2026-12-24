import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  FixOperationKind,
  type IDiagnostic,
  type ISuppressionRule,
  SuppressionKind,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';

const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-ignore-'));
const baseConfig =
  'organization: { name: acme }\nresources: {}\ntargets:\n  typescript: { package_name: acme }\n';

interface IMappingOutcome {
  rules: ISuppressionRule[];
  diagnostics: readonly IDiagnostic[];
}

let counter = 0;

/**
 * Loads and validates a config made of the base sections plus a `diagnostics` section, then maps
 * its ignore rules.
 *
 * @param ignoredYaml - the lines under `diagnostics.ignored`, indented by four spaces.
 */
function mapRules(ignoredYaml: string): IMappingOutcome {
  counter += 1;
  const path = join(temporaryDirectory, `stainless-${counter}.yml`);
  writeFileSync(path, `${baseConfig}diagnostics:\n  ignored:\n${ignoredYaml}`);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(path, collector);
  const config = configModule.configValidationService.validate(document, collector);
  if (config === null) {
    throw new Error('the test config did not validate');
  }
  const mappingCollector = new DiagnosticCollector(diagnosticCatalogue);
  const rules = configModule.diagnosticIgnoreRuleService.toSuppressionRules(
    config,
    document.positions,
    mappingCollector,
  );
  return { rules, diagnostics: mappingCollector.list() };
}

describe('DiagnosticIgnoreRuleService', () => {
  afterAll(() => {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  it('f4-acceptance-1: Model/Recommended: true is one everywhere rule at its key', () => {
    const { rules, diagnostics } = mapRules('    Model/Recommended: true\n');

    expect(rules).toMatchObject([
      {
        code: 'Model/Recommended',
        kind: SuppressionKind.everywhere,
        value: null,
        ruleLocation: { keyPath: 'diagnostics.ignored.Model/Recommended', line: 7 },
      },
    ]);
    expect(diagnostics).toEqual([]);
  });

  it('Model/Recommended as a key is one key path, not reported as Config/UndocumentedKey', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    counter += 1;
    const path = join(temporaryDirectory, `stainless-${counter}.yml`);
    writeFileSync(
      path,
      `${baseConfig}diagnostics:\n  ignored:\n    Model/Recommended: true\n    Endpoint/NotConfigured:\n      - location: get /health\n        reason: internal\n`,
    );
    const document = configModule.configLoaderService.load(path, collector);

    configModule.unhonouredKeyReportService.report({
      document,
      enabledTargets: ['typescript'],
      shippedTargets: ['typescript'],
      collector,
    });

    expect(document.positions.keyPaths()).toContain('diagnostics.ignored.Model/Recommended');
    expect(collector.list()).toEqual([]);
  });

  it('a plain-string entry "get /health" suppresses Endpoint/NotConfigured at #/paths/~1health/get', () => {
    const { rules, diagnostics } = mapRules('    Endpoint/NotConfigured:\n      - get /health\n');

    expect(diagnostics).toEqual([]);
    expect(rules).toMatchObject([
      {
        code: 'Endpoint/NotConfigured',
        kind: SuppressionKind.location,
        value: '/paths/~1health/get',
        ruleLocation: { keyPath: 'diagnostics.ignored.Endpoint/NotConfigured[0]' },
      },
    ]);
  });

  it('reads an object entry by its location, and a leading # is dropped from a pointer', () => {
    const { rules, diagnostics } = mapRules(
      "    Model/NotFound:\n      - { location: '#/components/schemas/Widget', reason: planned }\n      - { location: pagination, reason: planned }\n      - { target: typescript, reason: planned }\n      - { reason: planned }\n",
    );

    expect(rules.map((rule) => [rule.kind, rule.value])).toEqual([
      [SuppressionKind.location, '/components/schemas/Widget'],
      [SuppressionKind.location, 'pagination'],
      [SuppressionKind.target, 'typescript'],
      [SuppressionKind.everywhere, null],
    ]);
    expect(diagnostics).toEqual([]);
  });

  it('an entry with location and target is one rule carrying both', () => {
    const { rules } = mapRules(
      '    Model/NotFound:\n      - { location: /components/schemas/Widget, target: typescript, reason: planned }\n',
    );

    expect(rules).toMatchObject([
      {
        kind: SuppressionKind.location,
        value: '/components/schemas/Widget',
        target: 'typescript',
      },
    ]);
  });

  it('a surface acknowledgement keeps its <target>:<symbol> value and its trimmed reason', () => {
    const { rules, diagnostics } = mapRules(
      "    Breaking/SurfaceChanged:\n      - { location: 'typescript:Client.messages.create', reason: '  renamed on purpose  ' }\n      - get /health\n      - { target: typescript }\n",
    );

    expect(diagnostics.map((entry) => entry.code)).toEqual(['Config/IgnoreWithoutReason']);
    expect(rules.map((rule) => [rule.kind, rule.value, rule.reason])).toEqual([
      [SuppressionKind.location, 'typescript:Client.messages.create', 'renamed on purpose'],
      [SuppressionKind.location, '/paths/~1health/get', null],
      [SuppressionKind.target, 'typescript', null],
    ]);
  });

  it('an entry without reason raises Config/IgnoreWithoutReason and still applies', () => {
    const { rules, diagnostics } = mapRules(
      '    Model/NotFound:\n      - { location: /components/schemas/Widget }\n',
    );

    expect(rules).toHaveLength(1);
    expect(diagnostics).toMatchObject([
      {
        code: 'Config/IgnoreWithoutReason',
        severity: 'warning',
        location: {
          config: { keyPath: 'diagnostics.ignored.Model/NotFound[0]' },
        },
      },
    ]);
  });

  it('f4-acceptance-5: ignoring OpenAPISpecFatalError is Config/FatalNotSuppressible', () => {
    const { rules, diagnostics } = mapRules('    OpenAPISpecFatalError: true\n');

    expect(rules).toEqual([]);
    expect(diagnostics).toMatchObject([
      {
        code: 'Config/FatalNotSuppressible',
        severity: 'error',
        location: { config: { keyPath: 'diagnostics.ignored.OpenAPISpecFatalError' } },
        patch: {
          operations: [
            {
              kind: FixOperationKind.remove,
              keyPath: 'diagnostics.ignored.OpenAPISpecFatalError',
              value: null,
            },
          ],
        },
      },
    ]);
  });

  it('yields no rules when the config has no diagnostics section', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const rules = configModule.diagnosticIgnoreRuleService.toSuppressionRules(
      { organization: { name: 'acme' }, resources: {}, targets: {} },
      { positionOf: () => null, keyPaths: () => [] },
      collector,
    );

    expect(rules).toEqual([]);
  });
});

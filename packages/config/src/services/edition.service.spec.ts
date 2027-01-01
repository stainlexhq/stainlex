import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { ambiguousKeyPlacements } from '../constants/ambiguous-key-placements.constant.js';
import {
  editionRegistry,
  editionSwitchDefinitions,
  topLevelEditionScope,
} from '../constants/edition-registry.constant.js';
import { EditionSwitch } from '../enums/edition-switch.enum.js';
import type { IResolvedEditions } from '../interfaces/i-resolved-editions.js';
import type { IStainlessConfig } from '../interfaces/i-stainless-config.js';
import { EditionService } from './edition.service.js';
import { EditionSwitchDiagnosticService } from './edition-switch-diagnostic.service.js';
import { KeyPathService } from './key-path.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/', import.meta.url),
);
const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
const { editionService } = configModule;

const organization = { name: 'Acme' };

interface IEditionOutcome {
  editions: IResolvedEditions;
  diagnostics: readonly IDiagnostic[];
}

interface IFixtureEditionOutcome extends IEditionOutcome {
  config: IStainlessConfig;
}

/**
 * Resolves the editions of a fixture, loaded and validated the way a build does.
 *
 * @param fixtureName - file name under `test/fixtures/config/`.
 * @returns the config, the resolved editions and every diagnostic raised.
 */
function resolveFixture(fixtureName: string): IFixtureEditionOutcome {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, fixtureName),
    collector,
  );
  const config = configModule.configValidationService.validate(document, collector);
  if (config === null) {
    throw new Error(`fixture ${fixtureName} does not validate`);
  }
  const editions = editionService.resolve(config, collector, document.positions);
  return { config, editions, diagnostics: collector.list() };
}

/**
 * Resolves the editions of an in-memory config, which has no key positions.
 *
 * @param config - the validated config.
 * @returns the resolved editions and every diagnostic raised.
 */
function resolveConfig(config: IStainlessConfig): IEditionOutcome {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, 'empty.yml'),
    collector,
  );
  const editions = editionService.resolve(config, collector, document.positions);
  return { editions, diagnostics: collector.list() };
}

/**
 * Asks whether the TypeScript target switches to pnpm under a config.
 *
 * @param config - the validated config.
 * @returns the `typescriptPnpm` switch for the `typescript` target.
 */
function isPnpmOn(config: IStainlessConfig): boolean {
  return editionService.isSwitchOn(
    EditionSwitch.typescriptPnpm,
    resolveConfig(config).editions,
    config,
    'typescript',
  );
}

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-edition-text-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * A config that names one target edition, on the fifth line. The deprecated `node` target also
 * names its `package_name`, which its schema requires (M2-Q34, M2c Task 103).
 */
function targetEditionText(edition: string): string {
  const [target] = edition.split('.');
  const packageNameLine = target === 'node' ? '\n    package_name: acme' : '';
  return `organization:
  name: Acme
targets:
  ${target}:
    edition: ${edition}${packageNameLine}
environments: {}
resources: {}
readme: {}
`;
}

/**
 * Resolves the editions of a config written from text, loaded and validated the way a build does.
 *
 * @param name - the file name.
 * @param text - the config's text.
 * @returns the resolved editions and every diagnostic raised.
 */
function resolveText(name: string, text: string): IEditionOutcome {
  const configPath = join(temporaryDirectory, name);
  writeFileSync(configPath, text);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(document, collector);
  if (config === null) {
    throw new Error(`${name} does not validate`);
  }
  const editions = editionService.resolve(config, collector, document.positions);
  return { editions, diagnostics: collector.list() };
}

describe('EditionService', () => {
  it('f3-acceptance-1: 2026-01-30 without a typescript edition: perEndpointSecurity on, typescript.2025-10-08, typescriptPnpm off', () => {
    const { config, editions, diagnostics } = resolveFixture('edition-2026-01-30.yml');

    expect(diagnostics).toEqual([]);
    expect(editions).toEqual({
      topLevel: '2026-01-30',
      byTarget: [{ target: 'typescript', edition: 'typescript.2025-10-08' }],
    });
    expect(
      editionService.isSwitchOn(EditionSwitch.perEndpointSecurity, editions, config, null),
    ).toBe(true);
    expect(
      editionService.isSwitchOn(EditionSwitch.typescriptPnpm, editions, config, 'typescript'),
    ).toBe(false);
    expect(
      editionService.isSwitchOn(EditionSwitch.unionVariantNameFromTitle, editions, config, null),
    ).toBe(false);
  });

  it('f3-acceptance-3: 2026-13-01 raises Config/UnknownEdition listing the five valid dates', () => {
    const { editions, diagnostics } = resolveFixture('edition-unknown.yml');

    expect(editions.topLevel).toBe('2025-10-08');
    expect(diagnostics).toHaveLength(1);
    const [diagnostic] = diagnostics;
    expect(diagnostic?.code).toBe('Config/UnknownEdition');
    expect(diagnostic?.severity).toBe(DiagnosticSeverity.error);
    expect(diagnostic?.target).toBeNull();
    expect(diagnostic?.location.config).toEqual({
      file: join(fixtureDirectory, 'edition-unknown.yml'),
      line: 3,
      column: 1,
      keyPath: 'edition',
    });
    for (const validEdition of [
      '2025-10-08',
      '2025-10-10',
      '2026-01-30',
      '2026-02-23',
      '2026-05-06',
    ]) {
      expect(diagnostic?.message).toContain(validEdition);
    }
    expect(diagnostic?.message).toContain('2026-13-01');
  });

  it('a target edition with the wrong language prefix raises Config/UnknownEdition for that target', () => {
    const { editions, diagnostics } = resolveFixture('edition-target-wrong-language.yml');

    expect(editions.byTarget).toEqual([{ target: 'typescript', edition: 'typescript.2025-10-08' }]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.code).toBe('Config/UnknownEdition');
    expect(diagnostics[0]?.target).toBe('typescript');
    expect(diagnostics[0]?.location.config?.keyPath).toBe('targets.typescript.edition');
    expect(diagnostics[0]?.message).toContain('typescript.2025-10-08, typescript.2025-10-10');
    expect(diagnostics[0]?.message).not.toContain('python.2025-11-20');
  });

  it('settings.normalizer v1 turns normalizerV2 off under 2026-05-06', () => {
    const config: IStainlessConfig = {
      organization,
      edition: '2026-05-06',
      settings: { normalizer: 'v1' },
    };
    const { editions } = resolveConfig(config);

    expect(editionService.isSwitchOn(EditionSwitch.normalizerV2, editions, config, null)).toBe(
      false,
    );
    expect(
      editionService.isSwitchOn(EditionSwitch.perEndpointSecurity, editions, config, null),
    ).toBe(true);
  });

  it('turns normalizerV2 and union titles on under 2026-05-06 without any opt-out', () => {
    const config: IStainlessConfig = { organization, edition: '2026-05-06' };
    const { editions } = resolveConfig(config);

    expect(editionService.isSwitchOn(EditionSwitch.normalizerV2, editions, config, null)).toBe(
      true,
    );
    expect(
      editionService.isSwitchOn(EditionSwitch.unionVariantNameFromTitle, editions, config, null),
    ).toBe(true);
  });

  it('prefer_title_over_refnames false and per_endpoint_security false win over the edition', () => {
    const config: IStainlessConfig = {
      organization,
      edition: '2026-05-06',
      prefer_title_over_refnames: false,
      settings: { per_endpoint_security: false },
    };
    const { editions } = resolveConfig(config);

    expect(
      editionService.isSwitchOn(EditionSwitch.unionVariantNameFromTitle, editions, config, null),
    ).toBe(false);
    expect(
      editionService.isSwitchOn(EditionSwitch.perEndpointSecurity, editions, config, null),
    ).toBe(false);
  });

  it('settings.prefer_title_over_refnames false opts out too, and the top-level key wins over it', () => {
    const settingsOnly: IStainlessConfig = {
      organization,
      edition: '2026-02-23',
      settings: { prefer_title_over_refnames: false },
    };
    const both: IStainlessConfig = { ...settingsOnly, prefer_title_over_refnames: true };

    expect(
      editionService.isSwitchOn(
        EditionSwitch.unionVariantNameFromTitle,
        resolveConfig(settingsOnly).editions,
        settingsOnly,
        null,
      ),
    ).toBe(false);
    expect(
      editionService.isSwitchOn(
        EditionSwitch.unionVariantNameFromTitle,
        resolveConfig(both).editions,
        both,
        null,
      ),
    ).toBe(true);
  });

  it('the top-level edition does not cascade into targets', () => {
    const config: IStainlessConfig = {
      organization,
      edition: '2026-05-06',
      targets: { typescript: { package_name: 'acme' }, python: {} },
    };
    const { editions, diagnostics } = resolveConfig(config);

    expect(diagnostics).toEqual([]);
    expect(editions.byTarget).toEqual([
      { target: 'typescript', edition: 'typescript.2025-10-08' },
      { target: 'python', edition: 'python.2025-10-08' },
    ]);
    expect(isPnpmOn(config)).toBe(false);
  });

  it('a missing top-level edition resolves to the oldest, not the newest', () => {
    const { editions } = resolveConfig({ organization });

    expect(editions).toEqual({ topLevel: '2025-10-08', byTarget: [] });
  });

  it('typescript.2025-10-10 turns typescriptPnpm on, and package_manager yarn or npm opts out', () => {
    const typescript = { package_name: 'acme', edition: 'typescript.2025-10-10' };
    const withPackageManager = (packageManager: 'pnpm' | 'yarn' | 'npm'): IStainlessConfig => ({
      organization,
      targets: { typescript: { ...typescript, options: { package_manager: packageManager } } },
    });

    expect(isPnpmOn({ organization, targets: { typescript } })).toBe(true);
    expect(isPnpmOn(withPackageManager('pnpm'))).toBe(true);
    expect(isPnpmOn(withPackageManager('yarn'))).toBe(false);
    expect(isPnpmOn(withPackageManager('npm'))).toBe(false);
  });

  it('a target-scoped switch is off when no target is asked about', () => {
    const config: IStainlessConfig = {
      organization,
      targets: { typescript: { package_name: 'acme', edition: 'typescript.2025-10-10' } },
    };
    const { editions } = resolveConfig(config);

    expect(editionService.isSwitchOn(EditionSwitch.typescriptPnpm, editions, config, null)).toBe(
      false,
    );
  });

  it('go.2026-2-3 raises Config/UnverifiedEdition, not Config/UnknownEdition', () => {
    const { editions, diagnostics } = resolveText(
      'go-2026-2-3.yml',
      targetEditionText('go.2026-2-3'),
    );

    expect(editions.byTarget).toEqual([{ target: 'go', edition: 'go.2026-2-3' }]);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'Config/UnverifiedEdition',
      severity: DiagnosticSeverity.warning,
      target: 'go',
      location: { config: { keyPath: 'targets.go.edition', line: 5 } },
    });
    expect(diagnostics[0]?.message).toContain('go.2026-2-3');
  });

  it.each(['go.2026-03-10', 'go.2026-04-15'])('%s is unverified too', (edition) => {
    const { diagnostics } = resolveText(`${edition}.yml`, targetEditionText(edition));

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['Config/UnverifiedEdition']);
  });

  describe('the Go editions (M5b task 444)', () => {
    const goSwitchesOf = (
      edition: string,
      options?: IStainlessConfig['targets'],
    ): EditionSwitch[] => {
      const config: IStainlessConfig = {
        organization,
        targets: { go: { package_name: 'acme', edition, ...options?.go } },
      };
      const { editions } = resolveConfig(config);
      return Object.values(EditionSwitch).filter((editionSwitch) =>
        editionService.isSwitchOn(editionSwitch, editions, config, 'go'),
      );
    };

    it.each(['go.2025-10-08', 'go.2026-2-3', 'go.2026-03-10'])(
      '%s switches nothing on, so the two unverified editions behave as go.2025-10-08',
      (edition) => {
        expect(goSwitchesOf(edition)).toEqual([]);
      },
    );

    it('go.2026-04-15 turns goNullableMapItems on by default, and nullable_map_items: false opts out', () => {
      expect(goSwitchesOf('go.2026-04-15')).toEqual([EditionSwitch.goNullableMapItems]);
      expect(
        goSwitchesOf('go.2026-04-15', {
          go: { package_name: 'acme', options: { nullable_map_items: false } },
        }),
      ).toEqual([]);
    });

    it('f20-acceptance-4: only the stainlex-defined edition, the last row, switches the default timeout on', () => {
      const goRows = editionRegistry.filter(({ scope }) => scope === 'go');

      expect(goRows.map(({ edition, switchesOn }) => [edition, switchesOn])).toEqual([
        ['go.2025-10-08', []],
        ['go.2026-2-3', []],
        ['go.2026-03-10', []],
        ['go.2026-04-15', [EditionSwitch.goNullableMapItems]],
        ['go.2027-01-01', [EditionSwitch.goDefaultRequestTimeout]],
      ]);
    });

    it('go.2027-01-01 keeps the older switches, and default_request_timeout: false opts out of its own only', () => {
      expect(goSwitchesOf('go.2027-01-01')).toEqual([
        EditionSwitch.goNullableMapItems,
        EditionSwitch.goDefaultRequestTimeout,
      ]);
      expect(
        goSwitchesOf('go.2027-01-01', {
          go: { package_name: 'acme', options: { default_request_timeout: false } },
        }),
      ).toEqual([EditionSwitch.goNullableMapItems]);
    });

    it('a config that names no Go edition keeps the oldest, so no default timeout', () => {
      const config: IStainlessConfig = { organization, targets: { go: { package_name: 'acme' } } };
      const { editions } = resolveConfig(config);

      expect(editions.byTarget).toEqual([{ target: 'go', edition: 'go.2025-10-08' }]);
      expect(
        editionService.isSwitchOn(EditionSwitch.goDefaultRequestTimeout, editions, config, 'go'),
      ).toBe(false);
    });
  });

  it.each([
    'go.2025-10-08',
    'go.2027-01-01',
    'java.2025-10-08',
    'kotlin.2025-10-08',
    'ruby.2025-10-08',
    'php.2025-10-08',
    'csharp.2025-10-08',
    'terraform.2025-10-08',
    'cli.2025-10-08',
    'openapi.2025-10-08',
    'sql.2025-12-08',
  ])('accepts %s as a verified edition', (edition) => {
    const { editions, diagnostics } = resolveText(`${edition}.yml`, targetEditionText(edition));

    expect(diagnostics).toEqual([]);
    expect(editions.byTarget).toEqual([{ target: edition.split('.')[0], edition }]);
  });

  it('reads targets.node as typescript without its node.2025-10-08 edition, with one Migration/DeprecatedTarget warning (M2c Task 103)', () => {
    const { editions, diagnostics } = resolveText(
      'node.2025-10-08.yml',
      targetEditionText('node.2025-10-08'),
    );

    expect(diagnostics.map(({ code }) => code)).toEqual(['Migration/DeprecatedTarget']);
    expect(editions.byTarget).toEqual([{ target: 'typescript', edition: 'typescript.2025-10-08' }]);
  });

  it('accepts python.2025-11-20 as a known edition', () => {
    const { editions, diagnostics } = resolveConfig({
      organization,
      targets: { python: { edition: 'python.2025-11-20' } },
    });

    expect(diagnostics).toEqual([]);
    expect(editions.byTarget).toEqual([{ target: 'python', edition: 'python.2025-11-20' }]);
  });
});

describe('EditionService.reportAmbiguousPlacements', () => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-placements-'));

  afterAll(() => {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  /**
   * Writes a config, loads and validates it, and reports its ambiguous placements.
   *
   * @param text - the config's text.
   * @returns the placement findings alone, and the config's path.
   */
  function reportPlacements(text: string): readonly IDiagnostic[] {
    const configPath = join(temporaryDirectory, 'stainless.yml');
    writeFileSync(configPath, text);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(configPath, collector);
    const config = configModule.configValidationService.validate(document, collector);
    if (config === null) {
      throw new Error('the config did not validate');
    }
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    editionService.reportAmbiguousPlacements(config, document.positions, findings);
    return findings.list();
  }

  it('settings.prefer_title_over_refnames is read as the top-level key, with Migration/AmbiguousPlacement at it', () => {
    expect(
      reportPlacements(
        'organization: { name: acme }\nsettings: { prefer_title_over_refnames: false }\n',
      ),
    ).toEqual([
      {
        code: 'Migration/AmbiguousPlacement',
        severity: DiagnosticSeverity.note,
        message:
          'settings.prefer_title_over_refnames is read as prefer_title_over_refnames, its documented placement.',
        location: {
          spec: null,
          config: expect.objectContaining({
            line: 2,
            keyPath: 'settings.prefer_title_over_refnames',
          }) as unknown,
          surface: null,
        },
        target: null,
        fix: 'Move it to prefer_title_over_refnames.',
      },
    ]);
  });

  it('says the top-level key wins when both are written, and raises nothing when neither is', () => {
    expect(
      reportPlacements(
        'organization: { name: acme }\nprefer_title_over_refnames: true\nsettings: { prefer_title_over_refnames: false }\n',
      ).map(({ message }) => message),
    ).toEqual([
      'settings.prefer_title_over_refnames is the ambiguous placement of prefer_title_over_refnames; prefer_title_over_refnames is also set and wins.',
    ]);
    expect(reportPlacements('organization: { name: acme }\n')).toEqual([]);
  });
});

describe('EditionService.reportUnhonouredSwitches', () => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-editions-'));

  afterAll(() => {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  /**
   * Writes a config, loads and validates it, resolves its editions and reports its switches.
   *
   * @param name - the file name.
   * @param text - the config's text.
   * @param generatedTargets - the targets being generated; TypeScript by default.
   * @param reportingService - the edition service that reports; the module's by default.
   * @returns the switch findings alone.
   */
  function reportSwitches(
    name: string,
    text: string,
    generatedTargets: readonly string[] = ['typescript'],
    reportingService: EditionService = editionService,
  ): readonly IDiagnostic[] {
    const configPath = join(temporaryDirectory, name);
    writeFileSync(configPath, text);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(configPath, collector);
    const config = configModule.configValidationService.validate(document, collector);
    if (config === null) {
      throw new Error(`${name} did not validate`);
    }
    const editions = editionService.resolve(config, collector, document.positions);
    const findings = new DiagnosticCollector(diagnosticCatalogue);
    reportingService.reportUnhonouredSwitches(
      { config, editions, positions: document.positions, generatedTargets },
      findings,
    );
    return findings.list();
  }

  it('edition 2026-01-30 raises no Config/NotYetHonoured for perEndpointSecurity', () => {
    expect(
      reportSwitches('per-endpoint.yml', 'organization: { name: acme }\nedition: 2026-01-30\n'),
    ).toEqual([]);
  });

  it('typescript.2025-10-10 raises no Config/NotYetHonoured for typescriptPnpm: F21 reads it into the package manager (M2c task 107)', () => {
    expect(
      reportSwitches(
        'pnpm.yml',
        [
          'organization: { name: acme }',
          'targets:',
          '  typescript: { package_name: acme, edition: typescript.2025-10-10 }',
          '',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('edition 2026-05-06 raises the V2 normalizer Warning, and typescript.2025-10-10 beside it adds nothing', () => {
    const diagnostics = reportSwitches(
      'every-switch.yml',
      [
        'organization: { name: acme }',
        'edition: 2026-05-06',
        'targets:',
        '  typescript: { package_name: acme, edition: typescript.2025-10-10 }',
        '',
      ].join('\n'),
    );

    expect(
      diagnostics.map((diagnostic) => [
        diagnostic.severity,
        diagnostic.location.config?.keyPath,
        diagnostic.target,
        diagnostic.message,
      ]),
    ).toEqual([
      [
        DiagnosticSeverity.warning,
        'edition',
        null,
        'The V2 normalizer, which edition 2026-05-06 switches on, implements every documented difference from V1, but undocumented differences may remain.',
      ],
    ]);
  });

  it('the V2 normalizer raises one Config/NormalizerV2Unverified Warning at the edition key, naming the opt-out (D34)', () => {
    const configPath = join(temporaryDirectory, 'normalizer-v2.yml');

    expect(
      reportSwitches(
        'normalizer-v2.yml',
        [
          'organization: { name: acme }',
          'edition: 2026-05-06',
          'settings: { per_endpoint_security: false }',
          '',
        ].join('\n'),
      ),
    ).toEqual([
      {
        code: 'Config/NormalizerV2Unverified',
        severity: DiagnosticSeverity.warning,
        message:
          'The V2 normalizer, which edition 2026-05-06 switches on, implements every documented difference from V1, but undocumented differences may remain.',
        location: {
          spec: null,
          config: { file: configPath, line: 2, column: 1, keyPath: 'edition' },
          surface: null,
        },
        target: null,
        fix: 'Review the generated diff before releasing, or set settings.normalizer: v1 to opt out.',
        detail: 'Owner: F7.',
      },
    ]);
  });

  it('edition 2026-02-23 raises nothing: F7 honours union variant names that prefer the title', () => {
    expect(
      reportSwitches('title-first.yml', 'organization: { name: acme }\nedition: 2026-02-23\n'),
    ).toEqual([]);
  });

  it('puts the finding on the opt-out key when the config writes it without opting out', () => {
    const diagnostics = reportSwitches(
      'opt-out-written.yml',
      'organization: { name: acme }\nedition: 2026-05-06\nsettings: { normalizer: v2 }\n',
    );

    expect(diagnostics.map((diagnostic) => diagnostic.location.config?.keyPath)).toEqual([
      'settings.normalizer',
    ]);
  });

  it('raises nothing under the oldest edition, or when every switch is opted out', () => {
    expect(reportSwitches('oldest.yml', 'organization: { name: acme }\n')).toEqual([]);
    expect(
      reportSwitches(
        'opted-out.yml',
        [
          'organization: { name: acme }',
          'edition: 2026-05-06',
          'prefer_title_over_refnames: false',
          'settings: { per_endpoint_security: false, normalizer: v1 }',
          '',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  /**
   * An edition service over the real registry whose switch table holds one unhonoured TypeScript
   * Error switch, `typescriptPnpm`, so the downgrade path (G51) stays tested while every real
   * TypeScript switch is honoured (M2c task 107).
   */
  const unhonouredPnpmService = new EditionService(
    editionRegistry,
    new EditionSwitchDiagnosticService({
      ...editionSwitchDefinitions,
      [EditionSwitch.typescriptPnpm]: {
        ...editionSwitchDefinitions[EditionSwitch.typescriptPnpm],
        isHonoured: false,
      },
    }),
    new KeyPathService(),
    ambiguousKeyPlacements,
  );

  it('reports a switch as a Note when its target is not being generated', () => {
    const text = [
      'organization: { name: acme }',
      'targets:',
      '  typescript: { package_name: acme, skip: true, edition: typescript.2025-10-10 }',
      '',
    ].join('\n');

    expect(
      reportSwitches('skipped-target.yml', text, [], unhonouredPnpmService).map(
        (diagnostic) => diagnostic.severity,
      ),
    ).toEqual([DiagnosticSeverity.note]);
  });

  it('raises nothing for a top-level edition when no target is generated, its one Error switch (perEndpointSecurity) being honoured', () => {
    expect(
      reportSwitches(
        'no-target.yml',
        'organization: { name: acme }\nedition: 2026-05-06\n',
        [],
      ).map((diagnostic) => [diagnostic.severity, diagnostic.location.config?.keyPath]),
    ).toEqual([]);
  });

  /**
   * An edition service over the real registry whose switch table holds one unhonoured top-level
   * Error switch, `perEndpointSecurity`, so the downgrade path (G51) stays tested while every real
   * top-level switch is honoured (review I2).
   */
  const unhonouredTopLevelService = new EditionService(
    editionRegistry,
    new EditionSwitchDiagnosticService({
      ...editionSwitchDefinitions,
      [EditionSwitch.perEndpointSecurity]: {
        ...editionSwitchDefinitions[EditionSwitch.perEndpointSecurity],
        isHonoured: false,
      },
    }),
    new KeyPathService(),
    ambiguousKeyPlacements,
  );

  it.each([
    ['no target is generated, as a Note', [], DiagnosticSeverity.note],
    ['a target is generated, as an Error', ['typescript'], DiagnosticSeverity.error],
  ])(
    'reports an unhonoured top-level switch when %s, at the edition key',
    (_label, generatedTargets, severity) => {
      expect(
        reportSwitches(
          'unhonoured-top-level.yml',
          ['organization: { name: acme }', 'edition: 2026-01-30', ''].join('\n'),
          generatedTargets,
          unhonouredTopLevelService,
        ).map((diagnostic) => [
          diagnostic.code,
          diagnostic.severity,
          diagnostic.location.config?.keyPath,
        ]),
      ).toEqual([['Config/NotYetHonoured', severity, 'edition']]);
    },
  );
});

describe('EditionService.reportResolvedEditions', () => {
  it("names each scope's edition and its active switches", () => {
    const { config, editions } = resolveFixture('edition-2026-01-30.yml');
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(
      join(fixtureDirectory, 'edition-2026-01-30.yml'),
      collector,
    );

    editionService.reportResolvedEditions(editions, config, document.positions, collector);

    const [diagnostic, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(diagnostic).toMatchObject({
      code: 'Config/EditionsResolved',
      severity: DiagnosticSeverity.note,
    });
    expect(diagnostic?.message).toBe(
      'Editions resolved: 2026-01-30 (switches on: perEndpointSecurity); typescript.2025-10-08 (no switches on).',
    );
  });

  it('leaves out a switch the config opts out of', () => {
    const config: IStainlessConfig = {
      organization,
      edition: '2026-01-30',
      settings: { per_endpoint_security: false },
    };
    const { editions } = resolveConfig(config);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(
      join(fixtureDirectory, 'empty.yml'),
      collector,
    );

    editionService.reportResolvedEditions(editions, config, document.positions, collector);

    expect(collector.list()[0]?.message).toBe('Editions resolved: 2026-01-30 (no switches on).');
  });

  it('names the newest verified edition of a scope, skipping later unverified rows', () => {
    expect(editionService.newestVerifiedEdition(topLevelEditionScope)).toBe('2026-05-06');
    expect(editionService.newestVerifiedEdition('typescript')).toBe('typescript.2025-10-10');
    expect(editionService.newestVerifiedEdition('go')).toBe('go.2027-01-01');
    expect(editionService.newestVerifiedEdition('cobol')).toBeNull();

    // Without stainlex's own Go edition, the scope ends in three unverified rows.
    const stainlessOnlyService = new EditionService(
      editionRegistry.filter(({ edition }) => edition !== 'go.2027-01-01'),
      new EditionSwitchDiagnosticService(editionSwitchDefinitions),
      new KeyPathService(),
      ambiguousKeyPlacements,
    );
    expect(stainlessOnlyService.newestVerifiedEdition('go')).toBe('go.2025-10-08');
  });
});

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { ImportTargetCompletionService } from './import-target-completion.service.js';

/** The names the stub targets refuse, by target: a keyword, and names an SDK's code already uses. */
const refusedPackageNames: Readonly<Record<string, readonly string[]>> = {
  typescript: ['events'],
  python: ['class', 'httpx'],
  go: ['type', 'internal'],
};

const service = new ImportTargetCompletionService(
  createSourcePositionsModule().yamlSourceService,
  new YamlEditService(),
  {
    isClientNameWritable: (name): boolean =>
      /^[^A-Za-z0-9]*[A-Za-z]/.test(name) && name !== 'Array',
    isPackageNameWritable: (target, name): boolean =>
      !(refusedPackageNames[target] ?? []).includes(name),
    isModelNameFree: (): boolean => true,
  },
);

/** A guessed config for the three targets, of one organization. */
function configFor(organization: string, typescriptName: string): string {
  return [
    `organization: { name: ${organization} }`,
    'environments: { production: https://api.example.com }',
    'targets:',
    `  typescript: { package_name: ${typescriptName} }`,
    '  python: {}',
    '  go: {}',
    '',
  ].join('\n');
}

describe('ImportTargetCompletionService names (review I6, M4)', () => {
  it.each([
    ['Accounts', 'Accounts'],
    ['日本語 API', '日本語 API'],
  ])('keeps a usable title: %s', (title, expected) => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    expect(service.guessOrganizationName(title, collector)).toBe(expected);
    expect(collector.list()).toEqual([]);
  });

  it.each([
    ['123 Go!', 'SDK 123 Go!'],
    ['1Password', 'SDK 1Password'],
    ['Array', 'Array SDK'],
    ['日本語', 'sdk'],
  ])('names an SDK of %s %s, with a Note', (title, expected) => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    expect(service.guessOrganizationName(title, collector)).toBe(expected);
    expect(collector.list()).toMatchObject([
      { code: 'Import/Guessed', severity: DiagnosticSeverity.note },
    ]);
  });

  it.each([
    ['Class', 'package_name: class_sdk'],
    ['httpx', 'package_name: httpx_sdk'],
    ['Type', 'package_name: typesdk'],
    ['Internal', 'package_name: internalsdk'],
    ['Internal', 'go_module_path_override: github.com/internal-sdk/internal-sdk-go'],
    ['Accounts', 'go_module_path_override: github.com/accounts/accounts-go'],
    ['日本語', 'python: { package_name: sdk }'],
    ['日本語', 'go_module_path_override: github.com/sdk/sdk-go'],
  ])('guesses names the targets take for %s: %s', (organization, expected) => {
    const text = service.completeGuess(
      configFor(organization, 'acme'),
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(text).toContain(expected);
  });

  it.each(['complete', 'completeGuess'] as const)(
    '%s starts a new Go SDK on version 2, with a Note, and keeps a version that is written down',
    (step) => {
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const kept = configFor('Acme', 'acme').replace(
        'go: {}',
        'go: { options: { enable_v2: false } }',
      );

      expect(service[step](configFor('Acme', 'acme'), collector)).toContain('enable_v2: true');
      expect(collector.list().filter(({ code }) => code === 'Init/GoVersionSet')).toMatchObject([
        { message: expect.stringContaining('`targets.go.options.enable_v2` is `true`') as string },
      ]);
      expect(service[step](kept, new DiagnosticCollector(diagnosticCatalogue))).toContain(
        'enable_v2: false',
      );
    },
  );

  it('replaces a guessed npm name Node already has', () => {
    const text = service.completeGuess(
      configFor('Events', 'events'),
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(text).toContain('package_name: events-sdk');
  });
});

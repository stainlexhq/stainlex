import type { IJsonObject } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { YamlEditService, YamlSourceService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { NewTargetSetupService } from './new-target-setup.service.js';

const service = new NewTargetSetupService(new YamlSourceService(), new YamlEditService());
const createCollector = (): DiagnosticCollector => new DiagnosticCollector(diagnosticCatalogue);

/** A config's `targets`, with the organization a bare repository is filed under. */
const configFor = (go: string, cli: string): string =>
  `organization: { name: acme, github_org: acme }\ntargets:\n  go: ${go}\n  cli: ${cli}\n`;

describe('NewTargetSetupService (R92)', () => {
  it.each([
    ['the Go repository gives its module', '{ production_repo: acme/acme-go }', '{}'],
    ['github_org files the repository', '{ production_repo: acme-go }', '{}'],
    ['its own repository', '{ module_path: a.example/go }', '{ production_repo: acme/cli }'],
    [
      'its own module path',
      '{ module_path: a.example/go }',
      '{ options: { go_module_path_override: a.example/cli } }',
    ],
    ['it is skipped already', '{ skip: true }', '{ skip: true }'],
  ])('leaves a config alone: %s', (_, go, cli) => {
    const collector = createCollector();
    const text = configFor(go, cli);

    expect(service.skipUnbuildableCli(text, collector)).toBe(text);
    expect(service.isCliUnbuildable(text)).toBe(false);
    expect(collector.list()).toEqual([]);
  });

  it.each([
    ['a repository taken away', '{ production_repo: acme/acme-go }', '{ production_repo: null }'],
    ['no key that gives a module', '{ module_path: a.example/go }', '{ binary_name: acme }'],
  ])('skips a CLI with %s, once', (_, go, cli) => {
    const skipped = service.skipUnbuildableCli(configFor(go, cli), createCollector());

    expect(skipped).toBe(configFor(go, cli.replace(' }', ', skip: true }')));
    expect(service.skipUnbuildableCli(skipped, createCollector())).toBe(skipped);
  });

  it.each([
    ['CRLF', '\r\n'],
    ['LF', '\n'],
  ])('keeps %s line ends and a byte-order mark', (_, lineEnd) => {
    const lines = ['targets:', '  cli:', '    binary_name: acme', 'pagination: []', ''];
    const expected = lines.toSpliced(3, 0, '    skip: true');

    expect(service.skipUnbuildableCli(`\uFEFF${lines.join(lineEnd)}`, createCollector())).toBe(
      `\uFEFF${expected.join(lineEnd)}`,
    );
  });

  it('leaves a config that is no YAML to the config check', () => {
    expect(service.skipUnbuildableCli('targets: [', createCollector())).toBe('targets: [');
  });

  it('adds only the paths that are missing, and keeps every other key', () => {
    const text = 'targets: { cli: {}, docs: {}, openapi: { skip: true }, go: {} }\n';
    const workspace: IJsonObject = {
      openapi_spec: '../openapi.yml',
      targets: { cli: { output_path: '../mine' } },
    };
    const collector = createCollector();

    expect(
      service.addOutputPaths(text, workspace, '/project/.stainlex/workspace.json', collector),
    ).toEqual({
      openapi_spec: '../openapi.yml',
      targets: { cli: { output_path: '../mine' }, docs: { output_path: '../sdks/docs' } },
    });
    expect(collector.list().map(({ code }) => code)).toEqual(['Import/Guessed']);
    const complete = { targets: { cli: { output_path: 'a' }, docs: { output_path: 'b' } } };
    expect(service.addOutputPaths(text, complete, '/p/.stainlex/workspace.json', collector)).toBe(
      complete,
    );
  });
});

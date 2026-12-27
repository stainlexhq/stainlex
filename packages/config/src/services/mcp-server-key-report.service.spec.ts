import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  diagnosticCatalogue,
  DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';

const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
const honchoConfigPath = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/honcho/stainless.yml', import.meta.url),
);
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-mcp-keys-'));

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

/** Loads, validates and reports one config's MCP keys, dropping what validation itself raises. */
function reportFile(
  path: string,
  generatedTargets: readonly string[] = ['typescript'],
): readonly IDiagnostic[] {
  const configDocument = configModule.configLoaderService.load(
    path,
    new DiagnosticCollector(diagnosticCatalogue),
  );
  const config = configModule.configValidationService.validate(
    configDocument,
    new DiagnosticCollector(diagnosticCatalogue),
  );
  if (config === null) {
    throw new Error('the config did not validate');
  }
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  configModule.mcpServerKeyReportService.report({
    configDocument,
    config,
    generatedTargets,
    collector,
  });
  return collector.list();
}

/** Reports a config whose `targets.typescript` holds the given flow-style YAML after its package name. */
function reportTypescript(block: string): readonly IDiagnostic[] {
  const path = join(scratchDirectory, 'stainless.yml');
  writeFileSync(
    path,
    `organization: { name: acme }\ntargets:\n  typescript: { package_name: acme, ${block} }\n`,
  );
  return reportFile(path);
}

/** Reduces findings to code, severity and key path. */
const summarise = (diagnostics: readonly IDiagnostic[]): ReadonlyArray<readonly string[]> =>
  diagnostics.map(({ code, severity, location }) => [
    code,
    severity,
    location.config?.keyPath ?? '',
  ]);

const mcpServerKeyPath = 'targets.typescript.options.mcp_server';

describe('McpServerKeyReportService (F31, D198)', () => {
  it('notes enable_all_resources as deprecated', () => {
    const diagnostics = reportFile(honchoConfigPath);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'Config/Deprecated',
        severity: DiagnosticSeverity.note,
        message:
          'targets.node.options.mcp_server.enable_all_resources is deprecated and has no effect: endpoint tools expose every method unless `mcp: false`.',
        target: 'node',
      }),
    ]);
    expect(diagnostics[0]?.detail).toContain('F31');
    expect(diagnostics[0]?.location.config?.line).toBe(93);
  });

  it('reports nothing in a run that does not generate TypeScript (R41)', () => {
    expect(reportFile(honchoConfigPath, ['python'])).toEqual([]);
  });

  it('notes enable_get_agentic_help_tool as deprecated: the tool was removed', () => {
    const [diagnostic, ...rest] = reportTypescript(
      'options: { mcp_server: { enable_get_agentic_help_tool: true } }',
    );

    expect(rest).toEqual([]);
    expect(diagnostic).toMatchObject({ code: 'Config/Deprecated', severity: 'note' });
    expect(diagnostic?.message).toContain('the tool was removed');
  });

  it('notes host.stainless as a hosted-service key', () => {
    const diagnostics = reportTypescript('options: { mcp_server: { host: { stainless: true } } }');

    expect(summarise(diagnostics)).toEqual([
      ['Migration/HostedServiceKey', 'note', `${mcpServerKeyPath}.host.stainless`],
    ]);
  });

  it('warns when the MCP release branch differs from the SDK', () => {
    const diagnostics = reportTypescript(
      'production_repo: "acme/sdk#stable", options: { mcp_server: { publish: { release: { branch: next, prerelease: true } } } }',
    );

    expect(summarise(diagnostics)).toEqual([
      ['Config/KeyNotApplicable', 'warning', `${mcpServerKeyPath}.publish.release.branch`],
      ['Config/KeyNotApplicable', 'warning', `${mcpServerKeyPath}.publish.release.prerelease`],
    ]);
    expect(diagnostics.map(({ message }) => message)).toEqual([
      expect.stringContaining('`stable`'),
      expect.stringContaining('`false`'),
    ]);
  });

  it("accepts MCP release keys equal to the SDK's own", () => {
    const diagnostics = reportTypescript(
      'production_repo: "acme/sdk#stable", publish: { release: { prerelease: true } }, options: { mcp_server: { publish: { release: { branch: stable, prerelease: true } } } }',
    );

    expect(diagnostics).toEqual([]);
  });

  it('raises nothing for one tool off, a bare true, false or no MCP server', () => {
    const blocks = [
      'options: { mcp_server: { enable_code_tool: false } }',
      'options: { mcp_server: true }',
      'options: { mcp_server: false }',
      'options: {}',
    ];

    expect(blocks.flatMap(reportTypescript)).toEqual([]);
  });
});

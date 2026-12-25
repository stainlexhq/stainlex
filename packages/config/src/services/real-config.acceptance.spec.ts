import { readdirSync } from 'node:fs';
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
import type { IConfigDocument } from '../interfaces/i-config-document.js';
import { KeyPathService } from './key-path.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/', import.meta.url),
);
const realDirectory = join(fixtureDirectory, 'real');
const everyKeyConfigPath = join(fixtureDirectory, 'every-key', 'stainless.yml');
const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
const keyPathService = new KeyPathService();
const shippedTargets = ['typescript'];

/** The real public configs, one directory per `<owner>-<repo>`, then the synthetic every-key one. */
const fixturePaths: readonly string[] = [
  ...readdirSync(realDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(realDirectory, entry.name, 'stainless.yml'))
    .sort(),
  everyKeyConfigPath,
];

interface IConfigCheck {
  document: IConfigDocument;
  diagnostics: readonly IDiagnostic[];
  validationErrors: readonly IDiagnostic[];
}

/**
 * Loads, validates and reports one config, the way `stainlex generate` meets it.
 *
 * @param configPath - the config file.
 * @returns the loaded document and every diagnostic raised, with the validation errors apart.
 */
function checkConfig(configPath: string): IConfigCheck {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(configPath, collector);
  configModule.configValidationService.validate(document, collector);
  const validationErrors = collector
    .list()
    .filter((diagnostic) => diagnostic.severity === DiagnosticSeverity.error);
  const enabledTargets = document.positions
    .keyPaths()
    .map((keyPath) => keyPathService.parse(keyPath))
    .filter((tokens) => tokens.length === 2 && tokens[0] === 'targets')
    .map((tokens) => tokens[1] ?? '');
  configModule.unhonouredKeyReportService.report({
    document,
    enabledTargets,
    shippedTargets,
    collector,
  });
  return { document, diagnostics: collector.list(), validationErrors };
}

/**
 * Lists the documented key paths of a document that are neither honoured, nor a container that
 * sits above an honoured key (it has no effect of its own: its children decide), nor covered by a
 * `Config/NotYetHonoured` finding on themselves or an ancestor (R19).
 */
function listSilentKeys(
  document: IConfigDocument,
  diagnostics: readonly IDiagnostic[],
): readonly string[] {
  const unhonouredKeyCodes = ['Config/NotYetHonoured', 'Docs/OpenApiTargetMissing'];
  const notYetHonouredTokens = diagnostics
    .filter(({ code }) => unhonouredKeyCodes.includes(code))
    .map((diagnostic) => keyPathService.parse(diagnostic.location.config?.keyPath ?? ''));
  return document.positions.keyPaths().filter((keyPath) => {
    if (configModule.keyOwnershipRegistryService.ownerOf(keyPath) === null) {
      return false;
    }
    const tokens = keyPathService.parse(keyPath);
    const isHonouredOrContainer = honouredKeys.some(
      (keyPattern) =>
        keyPathService.matches(keyPattern, tokens) ||
        keyPathService.isAncestorOf(keyPattern, tokens),
    );
    const isReported = notYetHonouredTokens.some(
      (reported) =>
        reported.length <= tokens.length &&
        reported.every((token, position) => tokens[position] === token),
    );
    return !isHonouredOrContainer && !isReported;
  });
}

describe('F2 acceptance 1: real and synthetic configs', () => {
  it.each(fixturePaths)(
    'f2-acceptance-1: %s validates with zero errors and every documented key is honoured or reported',
    (configPath) => {
      const { document, diagnostics, validationErrors } = checkConfig(configPath);

      expect(validationErrors).toEqual([]);
      expect(listSilentKeys(document, diagnostics)).toEqual([]);
    },
  );

  it('real configs using undocumented transform commands validate with zero errors', () => {
    const undocumentedCommandConfigs = [
      'scaleapi-scale-agentex',
      'stainless-docs-platform-stainless-v0',
    ].map((directory) => join(realDirectory, directory, 'stainless.yml'));

    for (const configPath of undocumentedCommandConfigs) {
      expect(checkConfig(configPath).validationErrors).toEqual([]);
    }
  });

  it('every-key config contains every keyOwnership config key at least once', () => {
    const { document } = checkConfig(everyKeyConfigPath);
    const documentTokens = document.positions
      .keyPaths()
      .map((keyPath) => keyPathService.parse(keyPath));

    const missingPatterns = keyOwnership
      .flatMap(({ keyPatterns }) => keyPatterns)
      .filter(
        (keyPattern) =>
          !documentTokens.some((tokens) => keyPathService.matches(keyPattern, tokens)),
      );

    expect(missingPatterns).toEqual([]);
  });
});

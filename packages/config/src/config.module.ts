import { linkSync } from 'node:fs';

import type { YamlSourceService } from '@stainlex/source-positions';
import { diagnosticCatalogue } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';

import { ambiguousKeyPlacements } from './constants/ambiguous-key-placements.constant.js';
import { documentedDefaultKeys } from './constants/documented-default-keys.constant.js';
import {
  editionRegistry,
  editionSwitchDefinitions,
} from './constants/edition-registry.constant.js';
import { keyOwnership } from './constants/key-ownership.constant.js';
import { honouredKeys } from './constants/honoured-keys.constant.js';
import { publishedSpecKeys } from './constants/published-spec-keys.constant.js';
import { stainlexKeySets } from './constants/stainlex-key-sets.constant.js';
import { undocumentedEffectKeys } from './constants/undocumented-effect-keys.constant.js';
import { stainlessConfigSchema } from './schemas/stainless-config.schema.js';
import type { IConfigModule } from './interfaces/i-config-module.js';
import { ConfigChoiceService } from './services/config-choice.service.js';
import { ConfigDiagnosticService } from './services/config-diagnostic.service.js';
import { ConfigLoaderService } from './services/config-loader.service.js';
import { ConfigValidationService } from './services/config-validation.service.js';
import { DiagnosticIgnoreRuleService } from './services/diagnostic-ignore-rule.service.js';
import { EditionService } from './services/edition.service.js';
import { EditionSwitchDiagnosticService } from './services/edition-switch-diagnostic.service.js';
import { KeyOwnershipRegistryService } from './services/key-ownership-registry.service.js';
import { KeyPathService } from './services/key-path.service.js';
import { McpServerKeyReportService } from './services/mcp-server-key-report.service.js';
import { StainlexConfigSchemaService } from './services/stainlex-config-schema.service.js';
import { StainlessFileScanService } from './services/stainless-file-scan.service.js';
import { UnhonouredKeyReportService } from './services/unhonoured-key-report.service.js';
import { WorkspaceDiscoveryService } from './services/workspace-discovery.service.js';
import { WorkspaceFileReaderService } from './services/workspace-file-reader.service.js';
import { WorkspaceFileWriterService } from './services/workspace-file-writer.service.js';

/**
 * Wires the config package: constructs its services and hands them to the composition root.
 *
 * @param yamlSourceService - the shared YAML parser from `@stainlex/source-positions`.
 * @returns the config services. All are stateless, so one instance serves the whole run.
 * @remarks
 * One Ajv instance compiles both schemas once, at wiring time, rather than on every validation.
 * `allErrors` makes it report every violation instead of stopping at the first (F4 "collect,
 * don't stop"). `allowUnionTypes` lets the stainless.yml schema write "boolean or object" as one
 * `type` list, so a wrong value is one finding rather than one per alternative.
 */
export function createConfigModule(yamlSourceService: YamlSourceService): IConfigModule {
  const ajv = new Ajv({ allErrors: true, allowUnionTypes: true });
  const keyPathService = new KeyPathService();
  const keyOwnershipRegistryService = new KeyOwnershipRegistryService(keyOwnership, keyPathService);
  const stainlexConfigSchema = new StainlexConfigSchemaService(
    stainlessConfigSchema,
    stainlexKeySets,
    keyPathService,
  ).compose();
  const configDiagnosticService = new ConfigDiagnosticService();
  const workspaceDiscoveryService = new WorkspaceDiscoveryService(
    new WorkspaceFileReaderService(yamlSourceService, ajv, configDiagnosticService, keyPathService),
    configDiagnosticService,
    new ConfigChoiceService(configDiagnosticService, new StainlessFileScanService()),
  );
  return {
    workspaceDiscoveryService,
    workspaceFileWriterService: new WorkspaceFileWriterService(
      workspaceDiscoveryService,
      (existingPath, newPath) => linkSync(existingPath, newPath),
    ),
    configLoaderService: new ConfigLoaderService(
      yamlSourceService,
      keyPathService,
      configDiagnosticService,
    ),
    stainlexConfigSchema,
    configValidationService: new ConfigValidationService(
      ajv,
      stainlexConfigSchema,
      keyPathService,
      configDiagnosticService,
    ),
    keyOwnershipRegistryService,
    diagnosticIgnoreRuleService: new DiagnosticIgnoreRuleService(
      keyPathService,
      configDiagnosticService,
      diagnosticCatalogue,
    ),
    editionService: new EditionService(
      editionRegistry,
      new EditionSwitchDiagnosticService(editionSwitchDefinitions),
      keyPathService,
      ambiguousKeyPlacements,
    ),
    mcpServerKeyReportService: new McpServerKeyReportService(),
    unhonouredKeyReportService: new UnhonouredKeyReportService(
      keyOwnershipRegistryService,
      keyPathService,
      {
        honouredKeys,
        undocumentedEffectKeys,
        publishedSpecKeys,
        documentedDefaultKeys,
      },
    ),
  };
}

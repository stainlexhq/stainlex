import { type IConfigModule, KeyPathService } from '@stainlex/config';
import type { SpecPointerService } from '@stainlex/openapi';
import type { YamlEditService } from '@stainlex/source-positions';

import { annotationConfigTargets } from './constants/annotation-config-targets.constant.js';
import { AnnotatedNodeWalkService } from './services/annotated-node-walk.service.js';
import { AnnotationRuleKeyService } from './services/annotation-rule-key.service.js';
import { AnnotationFragmentMergeService } from './services/annotation-fragment-merge.service.js';
import { ReadmeSettingsConfigService } from './services/readme-settings-config.service.js';
import { SpecAnnotationConversionService } from './services/spec-annotation-conversion.service.js';

/**
 * Wires the spec annotation engine over the documented config targets, for the `init` spec
 * bootstrap (the `x-readme` rows) and the importers that run a source's rule table.
 *
 * @param configModule - the config package's key-ownership registry, which the target list is checked against.
 * @param specPointerService - spells the JSON pointer of each annotated node.
 * @returns the engine.
 * @throws AnnotationConfigKeyUndocumentedException when a target names no documented key.
 */
export function createSpecAnnotationConversionService(
  configModule: IConfigModule,
  specPointerService: SpecPointerService,
): SpecAnnotationConversionService {
  const keyPathService = new KeyPathService();
  return new SpecAnnotationConversionService({
    annotationRuleKeyService: new AnnotationRuleKeyService(keyPathService, annotationConfigTargets),
    annotatedNodeWalkService: new AnnotatedNodeWalkService(specPointerService),
    annotationFragmentMergeService: new AnnotationFragmentMergeService(specPointerService),
    keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
    keyPathService,
    configTargets: annotationConfigTargets,
  });
}

/**
 * Wires the service `init` calls to map a spec's `x-readme` settings (M19 task 1521).
 *
 * @param configModule - the config package's key-ownership registry.
 * @param specPointerService - spells the JSON pointer of each annotated node.
 * @param yamlEditService - writes the converted keys into the config text.
 * @returns the service.
 */
export function createReadmeSettingsConfigService(
  configModule: IConfigModule,
  specPointerService: SpecPointerService,
  yamlEditService: YamlEditService,
): ReadmeSettingsConfigService {
  return new ReadmeSettingsConfigService(
    createSpecAnnotationConversionService(configModule, specPointerService),
    yamlEditService,
  );
}

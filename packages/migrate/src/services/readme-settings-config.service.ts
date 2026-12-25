import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { ISpecDocument } from '@stainlex/openapi';
import type { YamlEditService } from '@stainlex/source-positions';

import { readmeAnnotationRules } from '../constants/readme-annotation-rules.constant.js';
import type { SpecAnnotationConversionService } from './spec-annotation-conversion.service.js';

/**
 * Lays the config a spec's `x-readme` settings map to over a bootstrapped config, for `init` (M19
 * task 1521).
 *
 * @remarks
 * ReadMe keeps no local file, so the spec is the only place its settings are: there is no adapter
 * and no `--from readme`, and the rules run whenever the spec carries a ReadMe extension. The spec
 * is read, never edited.
 */
export class ReadmeSettingsConfigService {
  /**
   * @param specAnnotationConversionService - walks the spec with the `x-readme` rows.
   * @param yamlEditService - writes the converted keys into the config text.
   */
  public constructor(
    private readonly specAnnotationConversionService: SpecAnnotationConversionService,
    private readonly yamlEditService: YamlEditService,
  ) {}

  /**
   * Applies the settings.
   *
   * @param spec - the loaded spec; its bundled data is read, never edited.
   * @param configText - the config the bootstrap emitted.
   * @param collector - receives the findings the rows raise.
   * @returns the config text, unchanged when the spec carries no ReadMe extension.
   */
  public apply(spec: ISpecDocument, configText: string, collector: DiagnosticCollector): string {
    const { bundledDocument: document, positions } = spec;
    if (
      !readmeAnnotationRules.some(({ extensionName }) => Object.hasOwn(document, extensionName))
    ) {
      return configText;
    }
    const fragments = this.specAnnotationConversionService.convert(
      { document, positions, rules: readmeAnnotationRules },
      collector,
    );
    return this.yamlEditService.setEachIn(
      configText,
      fragments.map(({ keyPath, value }) => ({ segments: keyPath, value })),
    );
  }
}

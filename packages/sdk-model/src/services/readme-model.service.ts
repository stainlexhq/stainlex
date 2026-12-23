import {
  type IReadmeConfig,
  type IStainlessConfig,
  type ITypeScriptTargetConfig,
  readmeExampleTypeForms,
} from '@stainlex/config';

import type { IReadmeExampleTypeModel } from '../interfaces/i-readme-example-type-model.js';
import type { IReadmeModel } from '../interfaces/i-readme-model.js';

/** The variable the client has in README examples when the config does not name one (F34). */
const defaultClientVariableName = 'client';

/**
 * Reads the README settings of an SDK from the config (F34, M2-Q31).
 *
 * @remarks
 * `readme.include_stainless_attribution` defaults to `true`, as the config reference cites; a
 * migrated SDK keeps what its README shows, which adoption (not this service) decides. Only the
 * TypeScript target's `screencast` is read; the `readme_title` of the TypeScript, Python and Go
 * targets is read, each for its own writer.
 */
export class ReadmeModelService {
  /**
   * Builds the README settings.
   *
   * @param config - the validated config.
   * @returns the settings, every unset one at its default.
   */
  buildReadmeModel(config: IStainlessConfig): IReadmeModel {
    return {
      ...this.readTypeScriptSettings(config.targets?.typescript),
      ...this.readTargetTitles(config.targets),
      clientVariableName:
        config.client_settings?.default_client_example_name ?? defaultClientVariableName,
      includeAttribution: config.readme?.include_stainless_attribution ?? true,
      exampleTypes: this.listExampleTypes(config.readme),
    };
  }

  /** Reads the TypeScript target's `readme_title` and `screencast`, each `null` when unset. */
  private readTypeScriptSettings(
    target: ITypeScriptTargetConfig | undefined,
  ): Pick<IReadmeModel, 'title' | 'screencastUrl'> {
    return { title: target?.readme_title ?? null, screencastUrl: target?.screencast ?? null };
  }

  /** Reads the Python and Go targets' `readme_title`, each `null` when unset. */
  private readTargetTitles(
    targets: IStainlessConfig['targets'],
  ): Pick<IReadmeModel, 'pythonTitle' | 'goTitle'> {
    return {
      pythonTitle: targets?.python?.readme_title ?? null,
      goTitle: targets?.go?.readme_title ?? null,
    };
  }

  /** Lists the `readme.example_types` entries the config sets, in the schema's form order. */
  private listExampleTypes(readme: IReadmeConfig | undefined): IReadmeExampleTypeModel[] {
    return readmeExampleTypeForms.flatMap((kind) => {
      const entry = readme?.example_types?.[kind];
      return entry === undefined
        ? []
        : [
            {
              kind,
              model: entry.model ?? null,
              property: entry.property ?? null,
              option: entry.option ?? null,
            },
          ];
    });
  }
}

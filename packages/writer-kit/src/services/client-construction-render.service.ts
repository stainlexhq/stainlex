import type { ISdkModel } from '@stainlex/sdk-model';

import type { IRenderedArgument } from '../interfaces/i-rendered-argument.js';
import type { ILanguageProfile } from '../ports/language-profile.port.js';

/**
 * Writes the statement that constructs the SDK's client the way the README shows it: every required
 * option, read from its environment variable when it has one, else a placeholder. The README's
 * examples and the snippets both open with it, so the two never differ (F34, F36).
 */
export class ClientConstructionRenderService {
  /**
   * @param languageProfile - the target's profile, which cases client option names the way the
   *   writer does and writes the construction statement.
   */
  constructor(private readonly languageProfile: ILanguageProfile) {}

  /**
   * Writes the statement that constructs the client, with its required options and any extra ones.
   *
   * @param model - the SDK model, for the client class, its options and the variable's name.
   * @param extraOptions - further options, in the order they follow the required ones.
   * @returns the statement, as the target's profile writes it.
   */
  build(model: ISdkModel, extraOptions: readonly IRenderedArgument[]): string {
    const requiredOptions = model.client.options
      .filter((option) => option.isRequired)
      .map((option): IRenderedArgument => {
        const name = this.languageProfile.toClientOptionName(option.name, model.casing);
        return option.environmentVariable === null
          ? {
              name,
              valueSource: this.languageProfile.toScalarLiteral(
                `My ${model.client.className} ${this.languageProfile.toTitleWords(option.name, model.casing)}`,
              ),
              comment: null,
            }
          : {
              name,
              valueSource: this.languageProfile.renderEnvironmentRead(option.environmentVariable),
              comment: 'This is the default and can be omitted',
            };
      });
    return this.languageProfile.renderClientConstruction(
      model.readme.clientVariableName,
      model.client.className,
      [...requiredOptions, ...extraOptions],
    );
  }
}

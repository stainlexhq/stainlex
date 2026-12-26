import { findRootPackageName, type ISdkModel } from '@stainlex/sdk-model';
import {
  type ILanguageProfile,
  type IOutputFile,
  type MethodCallRenderService,
  requirePackageName,
} from '@stainlex/writer-kit';

import { readmeFilePath } from '../constants/readme-check.constant.js';
import type { IReadmeSlotCall } from '../interfaces/i-readme-slot-call.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type {
  IReadmeSectionSource,
  ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';

/**
 * Writes the SDK's `README.md`: what it is, how to install and call it, and how it behaves when a
 * request fails, is retried or times out (F34).
 *
 * @remarks
 * This service assembles the README: it resolves the package name and renders every README example
 * of the SDK model as a call, then puts the sections `ReadmeSectionService` writes in order,
 * leaving out the ones the SDK has no feature for. The order is the one the target profile plans
 * (`ILanguageProfile.readmeSectionPlan`). The model's README examples are already resolved
 * to their methods, so every call is built from the SDK model rather than written by hand.
 */
export class ReadmeFileService {
  /**
   * @param methodCallRenderService - renders the model's README examples as calls.
   * @param readmeSectionSources - the services that write the sections of the profile's target.
   * @param languageProfile - the writer's profile, whose target names the package the README
   *   installs.
   */
  constructor(
    private readonly methodCallRenderService: MethodCallRenderService,
    private readonly readmeSectionSources: readonly IReadmeSectionSource[],
    private readonly languageProfile: ILanguageProfile,
  ) {}

  /**
   * Builds the README.
   *
   * @param model - the SDK model: the client's name, options and defaults, the package name, the
   *   docs link, the README settings and the README examples.
   * @returns `README.md`.
   * @throws MissingPackageNameException when the model names no package for the profile's target, unless the
   *   profile writes its own section text (`renderReadmeSection`), which reads its own names: a CLI has none.
   * @remarks
   * Without a README example (none configured, or one that does not fit the SDK, which the SDK
   * model reports) the README still has its sections, but no code that calls a method: inventing a
   * call would mean inventing its arguments.
   */
  build(model: ISdkModel): IOutputFile {
    const context: IReadmeSectionContext = {
      model,
      packageName: this.resolvePackageName(model),
      slotCalls: this.buildSlotCalls(model),
    };
    const sections = this.buildSections(context).filter(
      (section): section is string => section !== null,
    );
    return { path: readmeFilePath, content: `${sections.join('\n\n')}\n` };
  }

  /** The package the README installs; empty for a profile with its own text whose target has none. */
  private resolvePackageName(model: ISdkModel): string {
    const { languageProfile } = this;
    const { target } = languageProfile;
    return languageProfile.renderReadmeSection === undefined
      ? requirePackageName(model, target)
      : (findRootPackageName(model, target) ?? '');
  }

  /**
   * Renders the model's README examples as calls, for a target whose sections are written by the
   * artefacts package. A target that writes its own section text (`renderReadmeSection`) renders
   * no call: its profile does not render a params object, so none could be.
   *
   * @param model - the SDK model.
   * @returns one call per README example; none for such a target.
   */
  private buildSlotCalls(model: ISdkModel): IReadmeSlotCall[] {
    if (this.languageProfile.renderReadmeSection !== undefined) {
      return [];
    }
    return model.readmeExamples.map((example) => ({
      example,
      call: this.methodCallRenderService.build(model, example, example.params),
    }));
  }

  /**
   * Writes every section the target profile plans, in its order, `null` for one the SDK has no
   * feature for.
   *
   * @param context - the section context.
   * @throws Error when the profile plans a kind no section source writes: a broken invariant.
   */
  private buildSections(context: IReadmeSectionContext): Array<string | null> {
    const builders = this.readmeSectionSources.reduce<ReadmeSectionBuilders>(
      (listed, source) => ({ ...listed, ...source.listBuilders() }),
      {},
    );
    return this.languageProfile.readmeSectionPlan.map((kind) => {
      const builder = builders[kind];
      if (builder === undefined) {
        throw new Error(
          `no section writes the README section ${kind} of ${this.languageProfile.target}`,
        );
      }
      return builder(context);
    });
  }
}

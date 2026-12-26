import {
  type IMethodModel,
  type IReadmeExampleModel,
  isSpreadBody,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';

import { findHandWrittenCode } from '../constants/hand-written-code.constant.js';
import { toRequiredValueCause } from '../constants/omitted-snippet-cause.constant.js';
import { listSdkJsonExampleNames } from '../constants/sdk-json-snippet-keys.constant.js';
import type { ICodeSnippetParts } from '../interfaces/i-code-snippet-parts.js';
import type { ICodeSnippetSet } from '../interfaces/i-code-snippet-set.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { IMethodCall } from '../interfaces/i-method-call.js';
import type {
  MethodCallSuppliedValues,
  MethodCallValueReader,
} from '../interfaces/i-method-call-values.js';
import type { INamedSnippet } from '../interfaces/i-named-snippet.js';
import type { ISnippetValueSource } from '../interfaces/i-snippet-value-source.js';
import type { ISnippetValues } from '../interfaces/i-snippet-values.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { ITestValueContext } from '../interfaces/i-test-value-context.js';
import type { ITargetWarning } from '../interfaces/i-target-warning.js';
import type { ITestValueEntry } from '../interfaces/i-test-value-entry.js';

/** What a snippet left without its call is said to have had done to it, in `Test/ValueOmitted`. */
const omissionConsequence = 'the snippet is not written';

/**
 * Renders one method's snippet per language: a whole program in the README's form (F36, D173,
 * E-10), for SDKJSON's `snippets['<language>.default']`, the MCP tools, the CLI help and the docs.
 *
 * @remarks
 * - **Values.** The method's README example (`readme.example_requests`, the first slot that names
 *   it) gives the values, as the README writes them; else each required parameter's value is derived
 *   by `TestValueDeriverService` from the type, required fields only, through the target's own type
 *   reader, and written by `TestValueLiteralService`. A required value no derivation gives, or a
 *   file, which no profile writes, leaves the snippet out with `Test/ValueOmitted`, as does a
 *   required value a README example leaves out (its `file_param`). A profile with its own call
 *   (`hasOwnSnippetCall`, Go) asks for each value itself, so only the shapes it writes are derived,
 *   and returns its own findings when it cannot write the call.
 * - **Order.** Arguments follow the method's parameters, which the SDK model holds in the shared
 *   field order (`schema-property-order.constant.ts`).
 * - **Streams.** A method that streams only when asked is called with its discriminator set, as
 *   the README's streaming section calls it (UNCONFIRMED: which form Stainless's default snippet of
 *   such a method takes).
 * - **Precedence.** The method's `x-stainless-snippets` entry for the language replaces the
 *   generated default verbatim; each `x-stainless-examples` request in the language adds a named
 *   snippet, verbatim (D174); `document: false` and a method the target does not write get none.
 */
export class CodeSnippetService {
  /**
   * @param parts - the target's profile, renderers, deriver and type reader.
   */
  constructor(private readonly parts: ICodeSnippetParts) {}

  /**
   * Renders a method's snippets in the profile's language.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @returns the snippets, or `null` when the profile writes no snippet language, the method is
   *   `document: false`, or the target does not write it.
   */
  renderMethodSnippets(model: ISdkModel, located: ILocatedResourceMethod): ICodeSnippetSet | null {
    const language = this.parts.languageProfile.snippetLanguage;
    if (language === null || !this.isSnippetWritten(located.method)) {
      return null;
    }
    const handWritten = findHandWrittenCode(located.method.snippets, language);
    if (handWritten !== undefined) {
      const customSnippets = this.listCustomSnippets(located.method, language);
      return { language, defaultSnippet: handWritten, customSnippets, warnings: [] };
    }
    const rendered = this.renderGeneratedSnippet(model, located);
    const customSnippets = this.listCustomSnippets(located.method, language);
    return typeof rendered === 'string'
      ? { language, defaultSnippet: rendered, customSnippets, warnings: [] }
      : { language, defaultSnippet: null, customSnippets, warnings: rendered };
  }

  /**
   * Lists a method's `x-stainless-examples` requests written in the language, verbatim, each named by
   * its example (`listSdkJsonExampleNames`: the title, else `Example <n>`, a repeat made unique;
   * D174, U-5).
   *
   * @param method - the method.
   * @param language - the snippet language.
   * @returns the named snippets, in spec order.
   */
  private listCustomSnippets(method: IMethodModel, language: string): INamedSnippet[] {
    const names = listSdkJsonExampleNames(method.examples);
    return method.examples.flatMap(({ requests }, index) => {
      const code = findHandWrittenCode(requests, language);
      return code === undefined ? [] : [{ name: names[index] ?? '', content: code }];
    });
  }

  /**
   * Writes the generated default snippet, or says why there is none: the values no snippet can
   * send, as `Test/ValueOmitted`, or the profile's own findings.
   */
  private renderGeneratedSnippet(
    model: ISdkModel,
    located: ILocatedResourceMethod,
  ): string | readonly ITargetWarning[] {
    const example = this.parts.snippetValueService.findReadmeExample(model, located);
    const isWrittenByShared = !this.parts.languageProfile.hasOwnSnippetCall;
    const values = isWrittenByShared ? this.resolveValues(model, located, example) : null;
    const blocking = values?.blocking ?? [];
    if (blocking.length > 0) {
      return blocking.map((omitted) => ({
        ...this.parts.testValueFindingService.toOmissionWarning(omitted, omissionConsequence),
        cause: toRequiredValueCause(omitted.reason),
      }));
    }
    return this.renderDefaultSnippet(model, located, example, values);
  }

  /**
   * Whether a method gets a snippet: it is documented and the target writes it, as a call or as a stream
   * alone. Go lists no stream-only method, since `listWrittenMethods` is what its `api.md` shows.
   *
   * @param method - the method.
   */
  private isSnippetWritten(method: IMethodModel): boolean {
    const { languageProfile } = this.parts;
    const isStreamed =
      !method.excludedTargets.includes(languageProfile.target) &&
      languageProfile.findWrittenStreaming(method) !== null;
    return (
      method.isDocumented &&
      (isStreamed || languageProfile.listWrittenMethods([method]).includes(method))
    );
  }

  /**
   * Writes the generated snippet through the profile.
   *
   * @param values - the shared call's values, or `null` for a profile that writes its own call.
   * @returns the snippet, or the warnings that say why the target cannot write the call.
   */
  private renderDefaultSnippet(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel | undefined,
    values: ISnippetValues | null,
  ): string | readonly ITargetWarning[] {
    const { languageProfile, clientConstructionRenderService } = this.parts;
    return languageProfile.renderSnippet({
      model,
      located,
      valueSource: this.buildValueSource(model, located, example),
      call: values === null ? null : this.buildCall(model, located, values),
      clientConstruction: values === null ? null : clientConstructionRenderService.build(model, []),
      isPaginated: located.method.pagination !== null,
      isStreamed: languageProfile.findWrittenStreaming(located.method) !== null,
    });
  }

  /**
   * Builds the call in README form: the example's JSON values, or the derived values, each read by
   * where it travels and its wire name, with a dual-mode stream's discriminator set.
   */
  private buildCall(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    values: ISnippetValues,
  ): IMethodCall {
    const { languageProfile, methodCallRenderService } = this.parts;
    const { exampleValues, derivedValues, composedNames } = values;
    const discriminator = this.findDiscriminator(located.method);
    const streamValue: MethodCallSuppliedValues =
      discriminator === null ? {} : { [discriminator]: languageProfile.toScalarLiteral(true) };
    const target = { resourcePath: located.resourcePath, methodName: located.method.name };
    if (exampleValues !== null) {
      return methodCallRenderService.build(model, target, exampleValues, streamValue);
    }
    const readValue: MethodCallValueReader = ({ location, wireName }) => {
      const isStreamField = location !== ParameterLocation.path;
      const derived = derivedValues.find(
        (value) => value.location === location && value.wireName === wireName,
      );
      return (isStreamField ? streamValue[wireName] : undefined) ?? derived?.source ?? null;
    };
    return methodCallRenderService.buildFromReader(model, target, readValue, composedNames);
  }

  /** The parameter that asks a dual-mode method the target streams for its stream, or `null`. */
  private findDiscriminator(method: IMethodModel): string | null {
    return this.parts.languageProfile.findWrittenStreaming(method)?.paramDiscriminator ?? null;
  }

  /**
   * Gives a profile that writes its own call the values per parameter: the example's, else each
   * required one derived when asked for.
   */
  private buildValueSource(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel | undefined,
  ): ISnippetValueSource {
    if (example !== undefined) {
      return {
        includesOptional: true,
        isSet: ({ wireName }) => Object.hasOwn(example.params, wireName),
        resolveValue: ({ wireName }): TestValue | null => {
          const value = example.params[wireName];
          return value === undefined ? null : this.parts.snippetValueService.toTestValue(value);
        },
      };
    }
    const context = this.buildValueContext(model, located);
    return {
      includesOptional: false,
      isSet: () => true,
      resolveValue: (parameter): TestValue | null => {
        const entries = this.parts.snippetValueService.deriveEntries(parameter, context, false);
        return Array.isArray(entries) ? (entries[0]?.value ?? null) : entries;
      },
    };
  }

  /**
   * Resolves the values the shared call sends: its README example's JSON, else each required
   * parameter's value, derived and written as source text.
   */
  private resolveValues(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel | undefined,
  ): ISnippetValues {
    const context = this.buildValueContext(model, located);
    const {
      snippetValueService,
      languageProfile: { target },
    } = this.parts;
    if (example !== undefined) {
      return this.readExampleValues(located, example, context);
    }
    const values: ISnippetValues = {
      exampleValues: null,
      derivedValues: [],
      composedNames: [],
      blocking: [],
    };
    for (const parameter of snippetValueService.listRequiredParameters(located.method, target)) {
      const entries = snippetValueService.deriveEntries(
        parameter,
        context,
        isSpreadBody(located.method, parameter),
      );
      if (Array.isArray(entries)) {
        this.addSources(parameter.location, entries, context, values);
      } else {
        values.blocking.push(entries);
      }
    }
    const composedEntries = snippetValueService.deriveComposedEntries(located.method, context);
    this.addSources(ParameterLocation.body, composedEntries, context, values);
    return { ...values, composedNames: composedEntries.map(({ wireName }) => wireName) };
  }

  /**
   * Reads a README example's values, with what blocks the snippet: a required value the example
   * leaves out, other than the stream discriminator `buildCall` sets.
   */
  private readExampleValues(
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel,
    context: ITestValueContext,
  ): ISnippetValues {
    const { snippetValueService, languageProfile } = this.parts;
    const discriminator = this.findDiscriminator(located.method);
    const blocking = snippetValueService
      .listExampleGaps(located, example, languageProfile.target)
      .filter(({ wireName }) => wireName !== discriminator)
      .map(({ wireName }) =>
        snippetValueService.toUnsentValue(wireName, wireName === example.fileParam, context),
      );
    return { exampleValues: example.params, derivedValues: [], composedNames: [], blocking };
  }

  /** Writes each derived entry as source text, or records a file, which no profile writes. */
  private addSources(
    location: ParameterLocation,
    entries: readonly ITestValueEntry[],
    context: ITestValueContext,
    values: ISnippetValues,
  ): void {
    const { testValueLiteralService } = this.parts;
    for (const { wireName, value } of entries) {
      const source = testValueLiteralService.render(value);
      if (source === null) {
        values.blocking.push(this.parts.snippetValueService.toUnsentValue(wireName, true, context));
      } else {
        values.derivedValues.push({ location, wireName, source });
      }
    }
  }

  /** The context every derived value of a method is found in, through the target's type reader. */
  private buildValueContext(model: ISdkModel, located: ILocatedResourceMethod): ITestValueContext {
    return this.parts.snippetValueService.buildValueContext(
      model,
      located,
      this.parts.createTypeReader(model),
    );
  }
}

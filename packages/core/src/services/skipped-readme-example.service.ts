import {
  type IReadmeExampleModel,
  type ISdkModel,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
  isSpreadBody,
} from '@stainlex/sdk-model';

import type { INamedMethod } from '../interfaces/i-named-method.js';
import type { IReadmeExampleFallback } from '../interfaces/i-readme-example-fallback.js';
import type { IReadmeExampleResolution } from '../interfaces/i-readme-example-resolution.js';
import type { ShapeMemberService } from './shape-member.service.js';

/** The slot every other slot inherits from, and so the first fallback. */
const defaultSlot = 'default';

/**
 * Keeps a target's README from calling a method `--skip-unsupported` left out of its SDK (task 1367,
 * ruling RD-1, design v1 §4.4).
 *
 * @remarks
 * - An example whose method the target leaves out calls the `default` example's method instead, when
 *   the target writes it; else the first method the target writes that takes no argument: a call
 *   to any other would mean inventing its arguments. With neither, the example is left out.
 * - `default` is resolved first, so a slot never falls back to a method the target leaves out.
 * - One finding per skipped method and fallback, naming every slot it served.
 * - A config `skip` is not handled here: the SDK model already reports its example as
 *   `ReadmeExample/EndpointNotConfigured` (Error) and writes no call (`ReadmeExampleService`).
 * - UNCONFIRMED: no pinned Stainless SDK or doc records what a README shows when its example method
 *   is not generated for a language.
 */
export class SkippedReadmeExampleService {
  /**
   * @param shapeMemberService - lists the SDK's methods by name.
   */
  constructor(private readonly shapeMemberService: ShapeMemberService) {}

  /**
   * Replaces each README example that calls a method the target leaves out.
   *
   * @param model - the model the target's writer writes: its skips already written in.
   * @param target - the target.
   * @returns the model's examples with the replacements, and one fallback per skipped method.
   */
  resolveReadmeExamples(model: ISdkModel, target: string): IReadmeExampleResolution {
    const methods = this.shapeMemberService.listNamedMethods(model);
    const isLeftOut = (example: IReadmeExampleModel): boolean =>
      this.findMethod(methods, example)?.method.excludedTargets.includes(target) === true;
    const fallbacks: IReadmeExampleFallback[] = [];
    const readmeExamples: IReadmeExampleModel[] = [];
    for (const example of model.readmeExamples) {
      if (!isLeftOut(example)) {
        readmeExamples.push(example);
        continue;
      }
      const replacement = this.buildReplacement(example, readmeExamples, methods, target);
      this.recordFallback(fallbacks, target, example, replacement);
      if (replacement !== null) {
        readmeExamples.push(replacement);
      }
    }
    return { readmeExamples, fallbacks };
  }

  /**
   * Builds the example that takes a skipped one's place: the `default` example's call, else a call
   * of the first written method that needs no argument.
   *
   * @param example - the skipped example.
   * @param resolved - the examples kept or replaced so far, `default` among them when it comes first.
   * @param methods - the SDK's methods.
   * @param target - the target.
   * @returns the replacement, or `null` when there is no method to call.
   */
  private buildReplacement(
    example: IReadmeExampleModel,
    resolved: readonly IReadmeExampleModel[],
    methods: readonly INamedMethod[],
    target: string,
  ): IReadmeExampleModel | null {
    const defaultExample = resolved.find(({ name }) => name === defaultSlot);
    if (defaultExample !== undefined && example.name !== defaultSlot) {
      return { ...defaultExample, name: example.name };
    }
    const argumentFree = methods.find(
      ({ method }) =>
        method.aliasOf === null &&
        !method.excludedTargets.includes(target) &&
        !this.needsArguments(method),
    );
    if (argumentFree === undefined) {
      return null;
    }
    const path = argumentFree.name.split('.');
    return {
      name: example.name,
      resourcePath: path.slice(0, -1),
      methodName: argumentFree.method.name,
      params: {},
      responseProperty: null,
      assignTo: null,
      fileParam: null,
      filePath: null,
      exampleProperties: null,
    };
  }

  /** Whether a call of the method must pass an argument: a positional one or a required params field. */
  private needsArguments(method: INamedMethod['method']): boolean {
    return method.parameters.some(
      (parameter) =>
        !isSpreadBody(method, parameter) &&
        (isPositionalArgument(parameter) ||
          (isParamsField(parameter) && isParameterRequiredInSignature(parameter))),
    );
  }

  /** Finds the method an example calls: its resource path and name, the method before its aliases. */
  private findMethod(
    methods: readonly INamedMethod[],
    example: IReadmeExampleModel,
  ): INamedMethod | undefined {
    const name = [...example.resourcePath, example.methodName].join('.');
    return methods.find((candidate) => candidate.name === name);
  }

  /** Adds the example's slot to the finding for its skipped method, opening it when it is the first. */
  private recordFallback(
    fallbacks: IReadmeExampleFallback[],
    target: string,
    example: IReadmeExampleModel,
    replacement: IReadmeExampleModel | null,
  ): void {
    const skippedMethod = [...example.resourcePath, example.methodName].join('.');
    const fallbackMethod =
      replacement === null ? null : [...replacement.resourcePath, replacement.methodName].join('.');
    const index = fallbacks.findIndex(
      (fallback) =>
        fallback.skippedMethod === skippedMethod && fallback.fallbackMethod === fallbackMethod,
    );
    const existing = fallbacks[index];
    if (existing === undefined) {
      fallbacks.push({ target, skippedMethod, fallbackMethod, slots: [example.name] });
    } else {
      fallbacks[index] = { ...existing, slots: [...existing.slots, example.name] };
    }
  }
}

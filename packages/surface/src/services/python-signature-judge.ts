import { ModelWireUse } from '@stainlex/sdk-model';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { PythonParameterConvention } from '../enums/python-parameter-convention.enum.js';
import type { IPythonParameter } from '../interfaces/i-python-parameter.js';
import type { IPythonSignature } from '../interfaces/i-python-signature.js';
import { takeBest, takeWorst } from './compatibility-verdicts.js';
import { parseSignature } from './python-signature-text.js';
import { judgeTypeText } from './python-type-text.js';

const variadicConventions = [
  PythonParameterConvention.variadicPositional,
  PythonParameterConvention.variadicKeyword,
];

/**
 * Finds the head parameter a base parameter became: a positional-only one is found by its place, a
 * keyword one by its name, and `*args` and `**kwargs` by themselves.
 *
 * @param base - the base's parameter.
 * @param candidates - the head's parameters.
 * @returns the match, or `undefined` when the parameter was removed or a keyword was renamed.
 */
function findMatch(
  base: IPythonParameter,
  candidates: readonly IPythonParameter[],
): IPythonParameter | undefined {
  if (variadicConventions.includes(base.convention)) {
    return candidates.find((candidate) => candidate.convention === base.convention);
  }
  if (base.convention === PythonParameterConvention.positionalOnly) {
    return candidates.find((candidate) => candidate.positionalIndex === base.positionalIndex);
  }
  return candidates.find(
    (candidate) =>
      candidate.name === base.name && !variadicConventions.includes(candidate.convention),
  );
}

/**
 * Judges how a caller may pass a parameter on both sides. Taking a place or a keyword it did not take
 * before (a positional-only or keyword-only parameter made standard) is `additive`; losing one, or
 * moving its place, is `breaking`.
 *
 * @param before - the base's parameter.
 * @param after - the head's, matched by {@link findMatch}.
 * @returns the verdict.
 */
function judgeConvention(before: IPythonParameter, after: IPythonParameter): CompatibilityVerdict {
  if (before.convention === after.convention) {
    return before.positionalIndex === after.positionalIndex
      ? CompatibilityVerdict.neutral
      : CompatibilityVerdict.breaking;
  }
  return after.convention === PythonParameterConvention.standard
    ? CompatibilityVerdict.additive
    : CompatibilityVerdict.breaking;
}

/**
 * Judges a parameter present on both sides.
 *
 * @param before - the base's parameter.
 * @param after - the head's.
 * @returns the worst verdict of how it is passed, its type (judged at the request position: a
 *   parameter is what a caller sends) and its default.
 */
function judgeMatched(before: IPythonParameter, after: IPythonParameter): CompatibilityVerdict {
  let defaultVerdict = CompatibilityVerdict.neutral;
  if (before.hasDefault && !after.hasDefault) {
    defaultVerdict = CompatibilityVerdict.breaking;
  } else if (!before.hasDefault && after.hasDefault) {
    defaultVerdict = CompatibilityVerdict.additive;
  }
  return takeWorst([
    judgeConvention(before, after),
    judgeTypeText(before.typeText, after.typeText, ModelWireUse.request),
    defaultVerdict,
  ]);
}

/**
 * Judges a parameter the head added: a caller that omits it still works only when it has a default or
 * collects the extra arguments.
 *
 * @param added - the added parameter.
 * @returns `additive` for a default or a variadic parameter, else `breaking`.
 */
function judgeAddedParameter(added: IPythonParameter): CompatibilityVerdict {
  const isOmittable = added.hasDefault || variadicConventions.includes(added.convention);
  return isOmittable ? CompatibilityVerdict.additive : CompatibilityVerdict.breaking;
}

/**
 * Judges a change between two Python signatures, parameter by parameter.
 *
 * @param before - the base's signature.
 * @param after - the head's.
 * @returns the worst verdict of its async-ness, return type (at the response position), matched
 *   parameters and added parameters;
 *   a parameter with no match (removed, or a keyword renamed) is `breaking`.
 */
export function judgeSignature(
  before: IPythonSignature,
  after: IPythonSignature,
): CompatibilityVerdict {
  const matched = new Set<IPythonParameter>();
  const parameterVerdicts = before.parameters.map((parameter) => {
    const match = findMatch(parameter, after.parameters);
    if (match === undefined) {
      return CompatibilityVerdict.breaking;
    }
    matched.add(match);
    return judgeMatched(parameter, match);
  });
  return takeWorst([
    before.isAsync === after.isAsync ? CompatibilityVerdict.neutral : CompatibilityVerdict.breaking,
    judgeTypeText(before.returnTypeText, after.returnTypeText, ModelWireUse.response),
    ...parameterVerdicts,
    ...after.parameters.filter((parameter) => !matched.has(parameter)).map(judgeAddedParameter),
  ]);
}

/**
 * Judges a change between two sets of overloads (one signature each is the common case). Each base
 * overload needs a head overload that still accepts its calls, so a removed overload is `breaking`;
 * one more overload in the head is `additive`; the same overloads in another order are `breaking`,
 * since a type checker picks the first that fits.
 *
 * @param beforeTexts - the base's signature texts, in declaration order.
 * @param afterTexts - the head's.
 * @returns the verdict.
 */
export function judgeOverloads(
  beforeTexts: readonly string[],
  afterTexts: readonly string[],
): CompatibilityVerdict {
  const afterSignatures = afterTexts.map(parseSignature);
  const isReordered =
    beforeTexts.length === afterTexts.length &&
    beforeTexts.every((text) => afterTexts.includes(text)) &&
    beforeTexts.some((text, index) => text !== afterTexts[index]);
  return takeWorst([
    isReordered ? CompatibilityVerdict.breaking : CompatibilityVerdict.neutral,
    afterTexts.length > beforeTexts.length
      ? CompatibilityVerdict.additive
      : CompatibilityVerdict.neutral,
    ...beforeTexts.map((text) =>
      takeBest(afterSignatures.map((after) => judgeSignature(parseSignature(text), after))),
    ),
  ]);
}

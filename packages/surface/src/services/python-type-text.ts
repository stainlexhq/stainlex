import { ModelWireUse } from '@stainlex/sdk-model';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { judgeAlternatives } from './position-policy.js';
import { splitTopLevel } from './python-signature-text.js';

const literalPattern = /^Literal\[([\s\S]*)\]$/;
const literalPrefix = 'Literal[';

/** The type that accepts every value. */
const anyType = 'Any';

/**
 * Lists the alternatives of a type's text: the members of its top-level union, with every `Literal`
 * written as one alternative per value, so `Literal["a", "b"]` and `Literal["a"] | Literal["b"]` list
 * the same.
 *
 * @param typeText - the type text.
 * @returns the alternatives, each once.
 */
function listAlternatives(typeText: string): Set<string> {
  const alternatives = new Set<string>();
  for (const part of splitTopLevel(typeText, ' | ')) {
    const values = literalPattern.exec(part)?.[1];
    if (values === undefined) {
      alternatives.add(part);
    } else {
      splitTopLevel(values, ', ').forEach((value) => alternatives.add(`${literalPrefix}${value}]`));
    }
  }
  return alternatives;
}

/**
 * Judges a change of a Python type text at a position: its alternatives (a `Literal`'s values one by
 * one, the language fact) are judged by the shared position policy, so an added value widens and a
 * removed one narrows. What a caller sends may also become `Any`, which accepts every value that the
 * base's type did.
 *
 * @param before - the base's type text.
 * @param after - the head's.
 * @param position - where the type sits: a parameter's is `request`, a return type's `response`.
 * @returns `neutral` for the same text, else the policy's verdict on the alternatives.
 */
export function judgeTypeText(
  before: string,
  after: string,
  position: ModelWireUse,
): CompatibilityVerdict {
  if (before === after) {
    return CompatibilityVerdict.neutral;
  }
  const alternatives = listAlternatives(after);
  return position === ModelWireUse.request && before !== '' && alternatives.has(anyType)
    ? CompatibilityVerdict.additive
    : judgeAlternatives(listAlternatives(before), alternatives, position);
}

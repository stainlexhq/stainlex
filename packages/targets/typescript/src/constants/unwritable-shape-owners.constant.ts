import { type IUnwritableShape, toRowShape, type UnwritableShapeKind } from '@stainlex/writer-kit';

import { typeScriptRefusalRows } from './typescript-refusal-rows.constant.js';

/**
 * Describes one shape the TypeScript writer cannot write yet, from its kind's refusal registry row
 * (`typeScriptRefusalRows`, task 1312): its owner and its user phrase are the row's.
 *
 * @param kind - what kind of shape it is.
 * @param specPointer - the spec node it comes from, or `null` for a shape only the config makes.
 * @param description - what it is, naming its subject, for example `method accounts.card: …`.
 * @param configKeyPath - the config key that makes a shape with no spec node, or `null`.
 * @returns the shape, for `TypeScriptWriter.findUnwritableShapes`.
 */
export const toUnwritableShape = (
  kind: UnwritableShapeKind,
  specPointer: string | null,
  description: string,
  configKeyPath: string | null = null,
): IUnwritableShape =>
  toRowShape(typeScriptRefusalRows[kind], { description, specPointer, configKeyPath });

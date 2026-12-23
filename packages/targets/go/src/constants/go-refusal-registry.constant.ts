import { type IUnwritableShapeRow, testValueShapeRows } from '@stainlex/writer-kit';

import { goClientRefusalRows } from './go-client-refusal-rows.constant.js';
import { goMethodRefusalRows } from './go-method-refusal-rows.constant.js';

/**
 * The Go refusal registry (task 1312, design v1 §6.2): every row a Go refusal is built from, the
 * writer-kit test-value rows included, in declaration order. The support matrix (task 1370)
 * renders it.
 */
export const goRefusalRegistry: readonly IUnwritableShapeRow[] = [
  ...Object.values(goClientRefusalRows),
  ...Object.values(goMethodRefusalRows),
  ...Object.values(testValueShapeRows),
];

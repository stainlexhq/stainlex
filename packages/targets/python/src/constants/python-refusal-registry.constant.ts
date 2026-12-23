import { type IUnwritableShapeRow, testValueShapeRows } from '@stainlex/writer-kit';

import {
  pythonClientRefusalRows,
  pythonWebhookRefusalRows,
} from './python-client-refusal-rows.constant.js';
import { pythonMethodRefusalRows } from './python-method-refusal-rows.constant.js';
import { pythonTypeRefusalRows } from './python-type-refusal-rows.constant.js';

/**
 * The Python refusal registry (task 1312, design v1 §6.2): every row a Python refusal is built
 * from, the writer-kit test-value rows included, in declaration order. The support matrix (task
 * 1370) renders it.
 */
export const pythonRefusalRegistry: readonly IUnwritableShapeRow[] = [
  ...Object.values(pythonClientRefusalRows),
  ...Object.values(pythonWebhookRefusalRows),
  ...Object.values(pythonMethodRefusalRows),
  ...Object.values(pythonTypeRefusalRows),
  ...Object.values(testValueShapeRows),
];

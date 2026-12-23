import {
  type IRefusalRegistryEntry,
  listRegistryEntries,
  testValueShapeRows,
} from '@stainlex/writer-kit';

import {
  pythonClientRefusalRows,
  pythonWebhookRefusalRows,
} from './python-client-refusal-rows.constant.js';
import { pythonMethodRefusalRows } from './python-method-refusal-rows.constant.js';
import { pythonTypeRefusalRows } from './python-type-refusal-rows.constant.js';

/**
 * The Python refusal registry (task 1312, design v1 §6.2): every row a Python refusal is built
 * from, the writer-kit test-value rows included, each with its stable id (`<table>.<key>`), in
 * declaration order. The support matrix (task 1370) renders it.
 */
export const pythonRefusalRegistry: readonly IRefusalRegistryEntry[] = [
  ...listRegistryEntries('client', pythonClientRefusalRows),
  ...listRegistryEntries('webhook', pythonWebhookRefusalRows),
  ...listRegistryEntries('method', pythonMethodRefusalRows),
  ...listRegistryEntries('type', pythonTypeRefusalRows),
  ...listRegistryEntries('testValue', testValueShapeRows),
];

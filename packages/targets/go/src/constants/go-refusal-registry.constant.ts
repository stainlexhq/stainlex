import {
  type IRefusalRegistryEntry,
  listRegistryEntries,
  testValueShapeRows,
} from '@stainlex/writer-kit';

import { goClientRefusalRows } from './go-client-refusal-rows.constant.js';
import { goMethodRefusalRows, goReOwnedRefusalRows } from './go-method-refusal-rows.constant.js';

/**
 * The Go refusal registry (task 1312, design v1 §6.2): every row a Go refusal is built from, the
 * phase 3 twins and the writer-kit test-value rows included, each with its stable id
 * (`<table>.<key>`), in declaration order. The support matrix (task 1370) renders it.
 */
export const goRefusalRegistry: readonly IRefusalRegistryEntry[] = [
  ...listRegistryEntries('client', goClientRefusalRows),
  ...listRegistryEntries('method', goMethodRefusalRows),
  ...listRegistryEntries('reOwned', goReOwnedRefusalRows),
  ...listRegistryEntries('testValue', testValueShapeRows),
];

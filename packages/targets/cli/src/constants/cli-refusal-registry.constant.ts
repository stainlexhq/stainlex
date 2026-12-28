import {
  type IRefusalRegistryEntry,
  listRegistryEntries,
  testValueShapeRows,
} from '@stainlex/writer-kit';

import { cliMethodRows, cliTargetRows } from './cli-unsupported-rows.constant.js';

/**
 * The CLI refusal registry (M10 task 793, appendix §C.1): every row a CLI finding is built from and the
 * writer-kit test-value rows, each with its stable id (`<table>.<key>`), in declaration order. The
 * support matrix renders it; the UNCONFIRMED forms, which are written, are `cliUnconfirmedForms`.
 */
export const cliRefusalRegistry: readonly IRefusalRegistryEntry[] = [
  ...listRegistryEntries('method', cliMethodRows),
  ...listRegistryEntries('target', cliTargetRows),
  ...listRegistryEntries('testValue', testValueShapeRows),
];

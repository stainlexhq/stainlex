import {
  type IRefusalRegistryEntry,
  listRegistryEntries,
  testValueShapeRows,
} from '@stainlex/writer-kit';

import {
  cliMethodRows,
  cliTargetRows,
  cliUnconfirmedRows,
} from './cli-unsupported-rows.constant.js';

/**
 * The CLI refusal registry (M10 task 793, appendix §C.1): every row a CLI finding is built from, the
 * UNCONFIRMED forms and the writer-kit test-value rows included, each with its stable id
 * (`<table>.<key>`), in declaration order. The support matrix renders it.
 */
export const cliRefusalRegistry: readonly IRefusalRegistryEntry[] = [
  ...listRegistryEntries('method', cliMethodRows),
  ...listRegistryEntries('target', cliTargetRows),
  ...listRegistryEntries('unconfirmed', cliUnconfirmedRows),
  ...listRegistryEntries('testValue', testValueShapeRows),
];

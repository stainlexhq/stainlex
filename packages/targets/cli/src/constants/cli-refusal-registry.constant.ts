import type { IRefusalRegistryEntry } from '@stainlex/writer-kit';

/**
 * The CLI refusal registry (M10 appendix §C.1): every row a CLI refusal is built from, each with its
 * stable id, in declaration order, which the support matrix renders.
 *
 * @remarks
 * Empty while the target is a preview scaffold (M8 task 713): the support matrix needs one
 * `*RefusalRegistry` export per target, and M10 task 793 fills its rows (the three
 * `CLI/Unsupported*` kinds, the command-name collision, the unresolved Go module, the UNCONFIRMED
 * rows and the writer-kit test-value rows) with `listRegistryEntries`.
 */
export const cliRefusalRegistry: readonly IRefusalRegistryEntry[] = [];

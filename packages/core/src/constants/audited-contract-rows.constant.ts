import { ContractRow } from '@stainlex/conformance';

/**
 * The contract rows the conformance row audit counts: every row except {@link ContractRow.harness}, in the
 * enum's order (MB-14).
 *
 * @remarks
 * The `mcp` row is the generated MCP server's, which the `mcp` target alone runs (F31, M9 task 762). For every other
 * target it is excepted (`addMcpRowExceptions`), as the other rows are for `mcp`.
 *
 * Derived from the enum, never listed by hand, so a row added to `ContractRow` is audited at once.
 * An unfiltered `stainlex conformance` run fails when one of these has no passing scenario, and the
 * pretty summary's `rows covered k/N` counts against its length.
 */
export const auditedContractRows: readonly ContractRow[] = Object.values(ContractRow).filter(
  (row) => row !== ContractRow.harness,
);

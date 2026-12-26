import { ContractRow } from '@stainlex/conformance';

/**
 * The contract rows the conformance row audit counts: every F20 row except
 * {@link ContractRow.harness} and {@link ContractRow.mcp}, in the enum's order (MB-14).
 *
 * @remarks
 * The `mcp` row is not of the contract every SDK keeps: it is the generated MCP server's, which one target runs
 * (F31, M9 task 762).
 *
 * Derived from the enum, never listed by hand, so a row added to `ContractRow` is audited at once.
 * An unfiltered `stainlex conformance` run fails when one of these has no passing scenario, and the
 * pretty summary's `rows covered k/N` counts against its length.
 */
export const auditedContractRows: readonly ContractRow[] = Object.values(ContractRow).filter(
  (row) => row !== ContractRow.harness && row !== ContractRow.mcp,
);

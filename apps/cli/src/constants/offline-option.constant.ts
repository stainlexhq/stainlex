/**
 * The `--offline` flag of `build`, `diff` and `conformance`, declared once so every command carries the same
 * definition.
 */
export const offlineOptionFlags = '--offline';

/** What `--offline` says in `--help` and the generated CLI reference. */
export const offlineOptionDescription =
  "use no network: check each SDK only with what is already in the cache, installing nothing (Python's uv venv and pinned pyright, Go's modules and toolchain); a target whose environment is not cached fails";

/** What `conformance --offline` says in `--help` and the generated CLI reference (M18 task 1355). */
export const conformanceOfflineOptionDescription =
  'outside a stainlex source checkout, use only the Python environment or Go modules already in the cache, installing nothing; a cold cache exits 2';

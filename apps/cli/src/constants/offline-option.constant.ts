/** The `--offline` flag of `build` and `diff`, declared once so both commands carry the same definition. */
export const offlineOptionFlags = '--offline';

/** What `--offline` says in `--help` and the generated CLI reference. */
export const offlineOptionDescription =
  "check each SDK only with check environments already in the cache, installing nothing (Python's uv venv and pinned pyright); a target whose environment is not cached fails";

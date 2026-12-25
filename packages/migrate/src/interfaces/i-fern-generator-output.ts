/**
 * A generator's `output` block (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml,
 * retrieved 2026-12-24).
 */
export interface IFernGeneratorOutput {
  /** `location`: `npm`, `maven`, `pypi`, `nuget`, `rubygems`, `postman` or `local-file-system`. */
  location: string | null;
  /** `package-name`: the registry package name. */
  packageName: string | null;
  /** `path`: the local directory, with `location: local-file-system`. */
  path: string | null;
}

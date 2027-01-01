/** One target of an F37 acme workspace: its config and where it is written. */
export interface IAcmeWorkspaceTarget {
  /** The target, as `stainlex.yml` names it. */
  readonly target: string;
  /** Its entries in `stainlex.yml`, as YAML flow-mapping entries. */
  readonly configKeys: string;
  /** Its `output_path`, relative to `.stainlex/workspace.json`. */
  readonly outputPath: string;
}

/** How the F37 suite writes an acme workspace: the spec, the config's variations and the targets. */
export interface IAcmeWorkspace {
  /** `00` for the acme spec as it is, `01` to `10` for `spec-variants/openapi-<variant>.yml`. */
  readonly specVariant: string;
  /** Whether the config also binds `get /internal/health` as a `health` resource. */
  readonly isBindingHealth: boolean;
  /** The targets the config names, in place of the fixture's TypeScript one. */
  readonly targets: readonly IAcmeWorkspaceTarget[];
}

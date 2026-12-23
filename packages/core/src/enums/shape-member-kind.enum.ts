/**
 * What an unwritable shape belongs to, when it belongs to one member a build can leave out (design
 * v1 §4.2, H-5 (d)): a method, a declared model or a pagination scheme.
 *
 * @remarks
 * A shape that belongs to none of these (the client, the package, a resource as a whole) blocks its
 * target even under `--skip-unsupported`.
 */
export enum ShapeMemberKind {
  method = 'method',
  model = 'model',
  paginationScheme = 'paginationScheme',
}

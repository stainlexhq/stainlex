/**
 * What one target's preview artefact is (F40: "an npm tarball, a Python wheel and sdist, a Go module
 * commit").
 */
export enum PreviewArtefactKind {
  /** `npm pack`'s tarball of the built TypeScript package. */
  npmTarball = 'npmTarball',
  /** `uv build`'s wheel and sdist of the Python package. */
  pythonDistribution = 'pythonDistribution',
  /** The Go module's directory, and its commit on `codegen/preview/<ref>` where the run has a clone. */
  goModuleCommit = 'goModuleCommit',
}

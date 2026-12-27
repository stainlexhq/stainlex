/**
 * A tool whose project `stainlex init` can import through one `IConfigImporter` adapter (M19 design
 * §4.1, D187).
 *
 * @remarks
 * Four sources, one adapter each. ReadMe is not one: it keeps no local file, so its `x-readme`
 * mapping runs as annotation rules inside the spec bootstrap (challenge round). A new source is one
 * member here, one adapter file and one registration line in `migrate.module.ts`.
 */
export enum ImportSource {
  /** `stainless.yml` and the Stainless workspace files. */
  stainless = 'stainless',
  /** A `fern/` folder with `fern.config.json`. */
  fern = 'fern',
  /** A `.speakeasy/` folder with `workflow.yaml` or `gen.yaml`. */
  speakeasy = 'speakeasy',
  /** A Mintlify `docs.json` or `mint.json` with an `api` block. */
  mintlify = 'mintlify',
}

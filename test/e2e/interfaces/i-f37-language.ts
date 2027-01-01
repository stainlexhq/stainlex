/** What differs between the languages F37's acceptance lines run on: where files are, and what custom code looks like. */
export interface IF37Language {
  /** The target, as `stainlex.yml` names it. */
  readonly target: string;
  /** The target's entries in `stainlex.yml`, as YAML flow-mapping entries. */
  readonly configKeys: string;
  /** The custom file acceptance 1 adds, in the directory the generator leaves to users. */
  readonly customFilePath: string;
  /** Its text, which uses the generated `Account`. */
  readonly customFileText: string;
  /** The generated file that declares `Account`, which acceptances 2, 4 and 5 edit on `next`. */
  readonly accountPath: string;
  /** The file the generator writes for the `health` resource alone, which acceptance 3 keeps. */
  readonly healthPath: string;
}

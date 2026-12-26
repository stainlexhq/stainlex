import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a target would be built but nothing says where to write it: the workspace file gives
 * it no `targets.<name>.output_path`, or there is no workspace file.
 *
 * @remarks
 * Exit `2`, invalid usage, like a missing config file: stainlex was run without the one input that
 * says where output goes. A default output path is UNCONFIRMED: the Stainless workspace docs cited
 * in `wiki/99-method/raw/03-platform-and-workflow.md` name the key but no default, so stainlex never
 * invents one (P1). It is raised before any target is written, so nothing is written.
 */
export class MissingOutputPathException extends DomainException {
  readonly code = 'missingOutputPath';

  readonly exitCode = 2;

  /**
   * @param target - the target with no output path.
   */
  constructor(readonly target: string) {
    super(
      `The ${target} target has no output path. Add targets.${target}.output_path to .stainlex/workspace.json, creating the file if there is none, for example {"targets":{"${target}":{"output_path":"../sdks/${target}"}}}. Paths in that file are relative to it. To leave the target out, set \`skip: true\` on targets.${target} in the config.`,
    );
  }
}

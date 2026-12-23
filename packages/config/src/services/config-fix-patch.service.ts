import { FixOperationKind, type IFixOperation, type IFixPatch } from '@stainlex/diagnostics';
import type { YamlEditService } from '@stainlex/source-positions';

import { FixPatchMoveDestinationInvalidException } from '../exceptions/fix-patch-move-destination-invalid.exception.js';
import { FixPatchValueInvalidException } from '../exceptions/fix-patch-value-invalid.exception.js';
import type { KeyPathService } from './key-path.service.js';

/**
 * Applies a diagnostic's machine-applicable patch to the config text (F4, Beyond Stainless).
 *
 * @remarks
 * Nothing in a run applies a patch: it is data in the diagnostic, for a tool to apply (the language
 * server, F44, phase 3) and for the round-trip test. Edits go through `YamlEditService`, so comments
 * and key order survive; its remarks name the formatting the YAML printer normalises.
 */
export class ConfigFixPatchService {
  constructor(
    private readonly keyPathService: KeyPathService,
    private readonly yamlEditService: YamlEditService,
  ) {}

  /**
   * Applies a patch's operations, in order, to the config file it was raised on.
   *
   * @param text - the config file's text: the file of the diagnostic's config location.
   * @param patch - the diagnostic's patch.
   * @returns the edited text, or `text` itself when the patch has no operations.
   * @remarks
   * - Each `keyPath` is read with the config's own key-path syntax, so a quoted name
   *   (`["Config/Odd.Code"]`) or a sequence index (`[0]`) addresses what it addresses in a location.
   * - A `move` carries its destination key path as `value`, read the same way; a `move` without
   *   one throws `FixPatchMoveDestinationInvalidException` before editing, never deleting the key.
   * - One ambiguity: `KeyPathService.parse` returns an unquoted name bare, so a quoted key whose
   *   name is itself `[n]` (`["[0]"]`) reads as the sequence index `n`. No Stainless key or
   *   diagnostic code has such a name, and no patch built today writes one.
   */
  applyFixPatch(text: string, patch: IFixPatch): string {
    return patch.operations.reduce((current, { kind, keyPath, value }) => {
      const segments = this.toSegments(keyPath);
      switch (kind) {
        case FixOperationKind.move:
          return this.yamlEditService.moveIn(
            current,
            segments,
            this.toSegments(this.requireString(kind, keyPath, value)),
          );
        case FixOperationKind.expand:
          return this.yamlEditService.expandIn(
            current,
            segments,
            this.requireString(kind, keyPath, value),
          );
        case FixOperationKind.append:
          return this.yamlEditService.appendIn(
            current,
            segments,
            this.requireString(kind, keyPath, value),
          );
        case FixOperationKind.set:
          return this.yamlEditService.setIn(current, segments, value);
        case FixOperationKind.remove:
          return this.yamlEditService.removeIn(current, segments);
      }
    }, text);
  }

  /**
   * Describes what a patch does to the config, for `lint --fix` to report (M18 task 1365).
   *
   * @param patch - the diagnostic's patch.
   * @returns one clause per operation, in order, joined by `; `: ``added `readme: {}` ``, ``removed `k` ``,
   *   ``moved `a` to `b` ``, ``expanded `k` under `endpoint` ``, ``added `x` to `k` ``.
   */
  describeFixPatch(patch: IFixPatch): string {
    return patch.operations
      .map(({ kind, keyPath, value }) => {
        const operand = typeof value === 'string' ? value : '';
        switch (kind) {
          case FixOperationKind.set:
            return `added \`${keyPath}: ${JSON.stringify(value)}\``;
          case FixOperationKind.remove:
            return `removed \`${keyPath}\``;
          case FixOperationKind.move:
            return `moved \`${keyPath}\` to \`${operand}\``;
          case FixOperationKind.expand:
            return `expanded \`${keyPath}\` under \`${operand}\``;
          case FixOperationKind.append:
            return `added \`${operand}\` to \`${keyPath}\``;
        }
      })
      .join('; ');
  }

  /**
   * Narrows the value of an operation that needs a string: a `move`'s destination key path, the
   * key an `expand` holds the scalar under, or the string an `append` adds.
   *
   * @throws FixPatchMoveDestinationInvalidException for a `move` without one, before any edit, so
   *   the key is never deleted; FixPatchValueInvalidException for an `expand` or `append` without one.
   */
  private requireString(
    kind: FixOperationKind,
    keyPath: string,
    value: IFixOperation['value'],
  ): string {
    if (typeof value === 'string') {
      return value;
    }
    throw kind === FixOperationKind.move
      ? new FixPatchMoveDestinationInvalidException(keyPath)
      : new FixPatchValueInvalidException(kind, keyPath);
  }

  /** Reads a key path into the plain segments `YamlEditService` addresses, a sequence index bare. */
  private toSegments(keyPath: string): string[] {
    return this.keyPathService
      .parse(keyPath)
      .map((token) => (this.keyPathService.isIndexToken(token) ? token.slice(1, -1) : token));
  }
}

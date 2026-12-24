import type { YamlEditService } from '@stainlex/source-positions';

import {
  schemaModelinePattern,
  stainlessSchemaUrlPattern,
  stainlexModeline,
} from '../constants/stainless-import.constant.js';
import { MigrationRewriteKind } from '../enums/migration-rewrite-kind.enum.js';
import type { IMigrationRewrite } from '../interfaces/i-migration-rewrite.js';

const nodeTargetPath: readonly string[] = ['targets', 'node'];
const nodeEditionPath: readonly string[] = [...nodeTargetPath, 'edition'];
const typescriptTargetPath: readonly string[] = ['targets', 'typescript'];

/**
 * Applies `stainlex migrate --write`'s opt-in rewrite to a config's text (F46, compatibility mode
 * §5): `targets.node` becomes `targets.typescript`.
 *
 * @remarks
 * - The rewrite applies only to the exact case it names, so a config that does not need it comes back
 *   as the same text and costs no write.
 * - `rewrite` never touches the `$schema` comment, so `migrate --write`'s output is unchanged;
 *   {@link rewriteModeline} is the comment rewrite (compatibility mode §2, M19 design §2.4), which
 *   the Stainless import applies beside the rename.
 * - The rename goes through `YamlEditService`, which keeps comments, key order and the key's place;
 *   it is not a `ConfigFixPatchService` patch, because a fix patch can write only `{}` and cannot
 *   move a value. Its remarks name the formatting the YAML printer normalises.
 */
export class MigrationRewriteService {
  /**
   * @param yamlEditService - edits the config's keys through the parser's document model.
   */
  constructor(private readonly yamlEditService: YamlEditService) {}

  /**
   * Rewrites the config text.
   *
   * @param text - the config's text, with LF line endings.
   * @returns the rewritten text, which rewrites applied and the edition the rename dropped.
   * @remarks
   * `targets.node` becomes `targets.typescript` only when `targets.typescript` is absent (both set
   * is a Fatal that stainlex cannot resolve) and loses its `edition`, as the loader does when it
   * reads the rename: `node.2025-10-08` is no `typescript` edition.
   */
  rewrite(text: string): IMigrationRewrite {
    const isRenameable =
      this.yamlEditService.hasIn(text, nodeTargetPath) &&
      !this.yamlEditService.hasIn(text, typescriptTargetPath);
    if (!isRenameable) {
      return { text, applied: [], droppedEdition: null };
    }
    const droppedEdition = this.yamlEditService.readStringIn(text, nodeEditionPath);
    const withoutEdition = this.yamlEditService.removeIn(text, nodeEditionPath);
    return {
      text: this.yamlEditService.renameKey(withoutEdition, nodeTargetPath, 'typescript'),
      applied: [MigrationRewriteKind.nodeTarget],
      droppedEdition,
    };
  }

  /**
   * Points the config's schema comment at stainlex's schema (M19 design §2.4).
   *
   * @param text - the config's text, with LF line endings.
   * @returns the text with line 1 the stainlex modeline: a Stainless modeline is replaced, and one is
   *   added when line 1 is no modeline. Every other byte is kept.
   * @remarks A modeline naming any other schema is the user's choice and is kept, as is the stainlex
   *   modeline itself, so a second run returns the same text.
   */
  rewriteModeline(text: string): string {
    const lineEnd = text.indexOf('\n');
    const firstLine = lineEnd === -1 ? text : text.slice(0, lineEnd);
    const schemaUrl = schemaModelinePattern.exec(firstLine)?.[1];
    if (schemaUrl === undefined) {
      return `${stainlexModeline}\n${text}`;
    }
    if (!stainlessSchemaUrlPattern.test(schemaUrl)) {
      return text;
    }
    return `${stainlexModeline}${text.slice(firstLine.length)}`;
  }
}

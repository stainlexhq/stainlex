import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { SpecPointerService } from '@stainlex/openapi';

import type { ISchemaFinding } from '../interfaces/i-schema-finding.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';

/**
 * Raises the findings about spec schemas (F7), each once per build however often the schema is
 * reached.
 *
 * @remarks
 * An undeclared schema is expanded again at every use, so without this one shared enum or recursive
 * schema would repeat its finding once per method. The finding is located at its schema, in the
 * spec and, when a transform wrote that schema, in the config (F5).
 */
export class SchemaDiagnosticService {
  /**
   * @param specPointerService - locates the schema a finding is about.
   */
  constructor(private readonly specPointerService: SpecPointerService) {}

  /**
   * Raises one finding, unless the build has already raised it at the same schema.
   *
   * @param context - the spec, the collector and the build's record of findings already raised.
   * @param finding - the finding and the pointer of its schema.
   */
  report(context: ISpecContext, finding: ISchemaFinding): void {
    const key = `${finding.code} ${finding.jsonPointer}`;
    if (context.reportedSchemaFindings.has(key)) {
      return;
    }
    context.reportedSchemaFindings.add(key);
    context.collector.add({
      code: finding.code,
      severity: finding.severity,
      message: finding.message,
      location: this.specPointerService.locateNode(context.spec.positions, finding.jsonPointer),
      target: null,
      fix: finding.fix,
      ...(finding.detail === undefined ? {} : { detail: finding.detail }),
    });
  }

  /**
   * Records a finding as already raised at a pointer, so `report` does not raise it there, when a
   * more specific finding has said the same thing about that node (a WebSocket event without its
   * discriminator, F14).
   *
   * @param context - the build's raised findings.
   * @param code - the code not to raise again.
   * @param jsonPointer - the node.
   */
  markReported(context: ISpecContext, code: string, jsonPointer: string): void {
    context.reportedSchemaFindings.add(`${code} ${jsonPointer}`);
  }

  /**
   * Turns a local `$ref` into the JSON pointer of the schema it names.
   *
   * @param reference - a reference such as `#/components/schemas/Account`.
   * @returns `/components/schemas/Account`; a reference that is not local is returned unchanged,
   *   which the locator places at its nearest known ancestor.
   */
  toSchemaPointer(reference: string): string {
    return reference.startsWith('#') ? reference.slice(1) : reference;
  }

  /**
   * Reports a reference loop at the schema the reference names: the schema is ignored.
   *
   * @param context - the spec, the collector and the findings already raised.
   * @param reference - the `$ref` met again.
   * @param isDirect - whether the schema is its own `$ref` (`Schema/DirectlyReferencesSelf`), rather
   *   than reached again through others (`Schema/RecursiveMustBeModel`).
   */
  reportLoop(context: ISpecContext, reference: string, isDirect: boolean): void {
    const jsonPointer = this.toSchemaPointer(reference);
    this.report(
      context,
      isDirect
        ? {
            code: 'Schema/DirectlyReferencesSelf',
            severity: DiagnosticSeverity.error,
            message: `${reference} is a $ref to itself, so it is ignored.`,
            jsonPointer,
            fix: 'Point the $ref at the node it means.',
          }
        : {
            code: 'Schema/RecursiveMustBeModel',
            severity: DiagnosticSeverity.error,
            message: `${reference} refers back to itself through its own $refs, so it is ignored.`,
            jsonPointer,
            fix: 'Break the cycle; a recursive schema can be declared as a model under resources.<resource>.models.',
          },
    );
  }

  /**
   * Reports a schema with no type information: a bare `{}` or an object with no properties.
   *
   * @param context - the spec, the collector and the findings already raised.
   * @param jsonPointer - the schema's pointer.
   * @param finding - what the schema lacks, as a sentence opening.
   */
  reportNoProperties(context: ISpecContext, jsonPointer: string, finding: string): void {
    this.report(context, {
      code: 'Schema/ObjectHasNoProperties',
      severity: DiagnosticSeverity.note,
      message: `${finding}, so its values are not typed.`,
      jsonPointer,
      fix: 'Describe its properties, or set x-stainless-any: true to confirm that any JSON value is meant.',
    });
  }
}

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';

import type { ISchemaContext } from '../interfaces/i-schema-context.js';

/**
 * Copies a build context for a type that only the documentation shows, such as an unwrapped response's envelope: no
 * SDK writes it, so building it must neither raise a finding nor name or share a type.
 *
 * @param context - the build's schema context.
 * @returns a context over the same spec and the same declared models, with a collector and records of its own.
 */
export const toQuietSchemaContext = <T extends ISchemaContext>(context: T): T => ({
  ...context,
  collector: new DiagnosticCollector(diagnosticCatalogue),
  reportedSchemaFindings: new Set<string>(),
  namingOverrideCarriers: new Map(),
  sharedTypes: null,
});

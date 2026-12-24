import { describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import { diagnosticCatalogue } from './diagnostic-catalogue.constant.js';
import { noteGroupPhrases } from './note-group-phrases.constant.js';

describe('noteGroupPhrases', () => {
  it('names only catalogue codes that may be a Note, each phrase carrying its count and code', () => {
    for (const [code, phrase] of Object.entries(noteGroupPhrases)) {
      const definition = diagnosticCatalogue.find((candidate) => candidate.code === code);

      expect(definition, `${code} is not in the catalogue`).toBeDefined();
      expect(definition?.allowedSeverities, `${code} cannot be a Note`).toContain(
        DiagnosticSeverity.note,
      );
      expect(phrase).toContain('{count}');
      expect(phrase).toContain(`(${code})`);
    }
  });
});

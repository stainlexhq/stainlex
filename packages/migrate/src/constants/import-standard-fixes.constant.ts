/**
 * The sentence an `Import/*` finding ends with when the importer has nothing more specific to
 * say (M19 design appendix §6.2).
 */
export const importStandardFixes = {
  /** `Import/NoEquivalent`. */
  noEquivalent: 'The generated SDK will differ here; compare with `stainlex diff`.',
  /** `Import/PartialMapping`. */
  partialMapping:
    'Check the key in stainlex.yml, and set it by hand where the source meant otherwise.',
  /** `Import/NotImported`. */
  notImported: 'Nothing to do: it has no effect on the SDK.',
  /** `Import/MissingValue`. */
  missingValue: 'Add the key to stainlex.yml.',
  /** `Import/MultipleApis`. */
  multipleApis:
    'Pick one with `--api <name>`, run once per API in the directory that will hold its config.',
  /** `Import/SpecNotLocal`. */
  specNotLocal: 'Export the spec into the repository and re-run with `--spec`.',
  /** `Import/UnsupportedSourceFormat`. */
  unsupportedSourceFormat: 'Export the API to OpenAPI and re-run.',
} as const;

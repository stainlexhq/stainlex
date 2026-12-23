import { ReadmeSectionKind } from '@stainlex/writer-kit';

/**
 * The sections of the Python README, in order. The headings are O's (`O README.md@b90fe1f`: title,
 * Documentation, Installation, Usage, Async usage with aiohttp, Using types, Handling errors with
 * Retries and Timeouts, Advanced, Versioning, Requirements); Nested params, Pagination and File
 * uploads appear only when the SDK has them, in the order L and H give them: Pagination before
 * Nested params (`L README.md:126,189@a345491`) and before File uploads (`H README.md:118,189@9be4f05`),
 * all after Using types. Contributing ends the README, after Requirements (`I README.md:442-448@12b6674`,
 * `L README.md:521-527@a345491`). The relative order of Nested params and File uploads is UNCONFIRMED: no
 * pin has both.
 */
export const pythonReadmeSectionPlan: readonly ReadmeSectionKind[] = [
  ReadmeSectionKind.introduction,
  ReadmeSectionKind.attribution,
  ReadmeSectionKind.documentation,
  ReadmeSectionKind.installation,
  ReadmeSectionKind.usage,
  ReadmeSectionKind.asyncUsage,
  ReadmeSectionKind.usingTypes,
  ReadmeSectionKind.pagination,
  ReadmeSectionKind.nestedParams,
  ReadmeSectionKind.fileUploads,
  ReadmeSectionKind.errors,
  ReadmeSectionKind.retries,
  ReadmeSectionKind.timeouts,
  ReadmeSectionKind.advancedUsage,
  ReadmeSectionKind.logging,
  ReadmeSectionKind.nullOrMissing,
  ReadmeSectionKind.rawResponses,
  ReadmeSectionKind.undocumentedRequests,
  ReadmeSectionKind.httpAgent,
  ReadmeSectionKind.httpResources,
  ReadmeSectionKind.versioning,
  ReadmeSectionKind.requirements,
  ReadmeSectionKind.contributing,
];

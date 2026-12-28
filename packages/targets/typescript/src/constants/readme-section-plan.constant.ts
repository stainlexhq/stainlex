import { ReadmeSectionKind } from '@stainlex/writer-kit';

/**
 * The sections of the TypeScript SDK's README, in order (F34). The artefacts leave out a section
 * the SDK has no feature for.
 */
export const readmeSectionPlan: readonly ReadmeSectionKind[] = [
  ReadmeSectionKind.introduction,
  ReadmeSectionKind.mcpServer,
  ReadmeSectionKind.installation,
  ReadmeSectionKind.usage,
  ReadmeSectionKind.streaming,
  ReadmeSectionKind.nestedParams,
  ReadmeSectionKind.fileUploads,
  ReadmeSectionKind.errors,
  ReadmeSectionKind.retries,
  ReadmeSectionKind.timeouts,
  ReadmeSectionKind.pagination,
  ReadmeSectionKind.advancedUsage,
  ReadmeSectionKind.treeShaking,
  ReadmeSectionKind.rawResponses,
  ReadmeSectionKind.logging,
  ReadmeSectionKind.undocumentedRequests,
  ReadmeSectionKind.httpAgent,
  ReadmeSectionKind.defaultHeaders,
  ReadmeSectionKind.browserSupport,
  ReadmeSectionKind.versioning,
  ReadmeSectionKind.requirements,
  ReadmeSectionKind.attribution,
];

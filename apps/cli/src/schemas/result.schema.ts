import { diffResultSchema } from '@stainlex/core';
import type { SchemaObject } from 'ajv';

import { adoptResultSchema } from './adopt-result.schema.js';
import { cliResultSchema } from './cli-result.schema.js';
import { conformanceResultSchema } from './conformance-result.schema.js';
import { explainResultSchema } from './explain-result.schema.js';
import { migrateResultSchema } from './migrate-result.schema.js';
import { postmanPushResultSchema, postmanResultSchema } from './postman-result.schema.js';
import { previewResultSchema } from './preview-result.schema.js';
import { releaseStatusResultSchema } from './release-status-result.schema.js';
import { workspaceStatusSchema } from './workspace-status.schema.js';

/**
 * What `stainlex schema --result` prints: every `--format json` result a command prints, as one
 * schema (F42 acceptance 5, MB-14).
 *
 * @remarks
 * - An `anyOf` of the closed result schemas, so a consumer validates any result against the one
 *   published schema: the build and lint result (`cliResultSchema`), the conformance result
 *   (`conformanceResultSchema`), the diff result (`diffResultSchema`), the explain result (`explainResultSchema`) and the migrate result
 *   (`migrateResultSchema`), the adopt result (`adoptResultSchema`), the preview result (`previewResultSchema`), the `postman generate` result (`postmanResultSchema`), the `postman push` result (`postmanPushResultSchema`), the release status result (`releaseStatusResultSchema`) and the workspace status and init document (`workspaceStatusSchema`). They are disjoint, since each is closed and requires keys the
 *   other lacks.
 * - Every member carries `schemaVersion` as the constant `cliResultSchemaVersion`, so the
 *   published schema has one version.
 * - Each member is added without its root-only `$schema` and its `title`: draft-07 (§7) says
 *   `$schema` must not appear in a subschema. The standalone constants keep both, because they are
 *   also compiled on their own.
 * - Registering a new result document means adding its schema here (unconfirmed form: the plan
 *   says only that the conformance schema is "registered for `schema --result`").
 */
export const resultSchema: SchemaObject = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'stainlex --format json results',
  anyOf: [
    adoptResultSchema,
    cliResultSchema,
    conformanceResultSchema,
    diffResultSchema,
    explainResultSchema,
    migrateResultSchema,
    postmanResultSchema,
    postmanPushResultSchema,
    previewResultSchema,
    releaseStatusResultSchema,
    workspaceStatusSchema,
  ].map(({ $schema: _rootOnlySchema, title: _memberTitle, ...member }) => member),
};

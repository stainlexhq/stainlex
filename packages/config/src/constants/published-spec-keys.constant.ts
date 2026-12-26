import { keyOwnership } from './key-ownership.constant.js';

/**
 * Documented `stainless.yml` keys that change the published OpenAPI spec, not the SDK (F36, F2).
 *
 * @remarks
 * These are honoured only when the config generates the `openapi` target, which writes that spec (F32,
 * M20 task 1547). Otherwise each raises a **Note**, never an Error: `Docs/OpenApiTargetMissing` when the
 * target is not enabled, `Config/NotYetHonoured` while it has no shipped writer. Stainless
 * writes the code samples into the spec it publishes for docs platforms
 * ([F36](../../../../wiki/02-spec/f36-code-samples.md)), and no pinned SDK whose config sets them shows a
 * trace of them. Honcho sets `code_samples: mintlify` (H `openapi.stainless.yml:166-167@d0fe5da`) and
 * honcho-python-core@9be4f05 holds no `codeSamples`, `code_samples` or `mintlify`; knock sets
 * `code_samples: { stainless: true }` (`test/fixtures/config/real/knocklabs-docs/stainless.yml:439-441`)
 * and knock-go@4b86a0d and knock-python@bed392e hold none either. The list is F36's own key patterns
 * from the key-ownership constant, so a key added to F36 is a Note without a second edit.
 */
export const publishedSpecKeys: readonly string[] =
  keyOwnership.find(({ feature }) => feature === 'F36')?.keyPatterns ?? [];

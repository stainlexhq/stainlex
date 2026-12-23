/**
 * Documented `stainless.yml` keys that change the published OpenAPI spec, not the SDK (F36, F2).
 *
 * @remarks
 * Until stainlex honours one of these, it raises a `Config/NotYetHonoured` **Note** for every target:
 * Stainless writes the code samples into the spec it publishes for docs platforms
 * ([F36](../../../../wiki/02-spec/f36-code-samples.md)), and no pinned SDK whose config sets them shows a
 * trace of them. Honcho sets `code_samples: mintlify` (H `openapi.stainless.yml:166-167@d0fe5da`) and
 * honcho-python-core@9be4f05 holds no `codeSamples`, `code_samples` or `mintlify`; knock sets
 * `code_samples: { stainless: true }` (`test/fixtures/config/real/knocklabs-docs/stainless.yml:439-441`)
 * and knock-go@4b86a0d and knock-python@bed392e hold none either. Same pattern syntax as the
 * key-ownership constant.
 */
export const publishedSpecKeys: readonly string[] = [
  'openapi.code_samples',
  'openapi.code_samples.*',
  'openapi.code_sample_languages',
  'openapi.code_sample_languages.*',
];

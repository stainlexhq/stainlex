/**
 * The plural phrase that stands for a run of repeated Notes of one code in the CLI's pretty output
 * (design v1 §5.4, F4), keyed by code; `{count}` is the number of Notes. Only codes that repeat per
 * endpoint, model, config section or key have one; any other code prints the generic
 * `note <code>: <n> notes`. The CLI appends `; \`--verbose\` lists them.`
 */
export const noteGroupPhrases: Readonly<Record<string, string>> = {
  'Endpoint/NotConfigured':
    '{count} endpoints are in the spec but not in the config (Endpoint/NotConfigured)',
  'Config/DiscoveryStep': '{count} steps of config discovery were taken (Config/DiscoveryStep)',
  'Config/DefaultApplied':
    '{count} config sections were filled from defaults (Config/DefaultApplied)',
  'Migration/AmbiguousPlacement':
    '{count} config keys are read at a second placement (Migration/AmbiguousPlacement)',
  'Method/FormUrlEncodedBody':
    '{count} endpoints take a form-urlencoded body (Method/FormUrlEncodedBody)',
  'Unsupported/ConstantNotEmitted':
    '{count} constants are not emitted (Unsupported/ConstantNotEmitted)',
  'Config/UnusedIgnore': '{count} ignore rules match nothing (Config/UnusedIgnore)',
};

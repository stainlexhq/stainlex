/**
 * The Python target's keys stainlex honours (F22), spread into `honouredKeys`: the package and
 * distribution names and `requires-python` (M4 task 325), `use_uv`, the licence classifier and the
 * Standard Webhooks extra (M5a task 430), the three HTTP connection limits (M5a task 411), and
 * `settings.sort_schema_properties` (M18 task 1329), which the Python models read; the TypeScript
 * and Go writers keep spec order, which is what its `false` asks.
 */
export const pythonHonouredKeys: readonly string[] = [
  'targets.python.package_name',
  'targets.python.project_name',
  'targets.python.options.python_version_range',
  'targets.python.options.use_uv',
  'targets.python.options.standardwebhooks_extra_name',
  'settings.python.license_classifier',
  'settings.sort_schema_properties',
  'client_settings.python.default_http_limits.max_connections',
  'client_settings.python.default_http_limits.max_keepalive_connections',
  'client_settings.python.default_http_limits.keepalive_expiry',
];

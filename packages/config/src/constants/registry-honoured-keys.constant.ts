/**
 * The keys that publish the TypeScript and the Python package to npm, JSR and PyPI (F39), spread into `honouredKeys`,
 * whose remarks say what each does.
 */
export const registryHonouredKeys: readonly string[] = [
  'targets.typescript.publish.npm',
  'targets.typescript.publish.npm.auth_method',
  'targets.typescript.publish.npm.release_environment',
  'targets.node.publish.npm',
  'targets.typescript.publish.jsr',
  'targets.typescript.publish.jsr.package_name',
  'targets.typescript.publish.jsr.use_access_token',
  'targets.typescript.publish.jsr.release_environment',
  'targets.node.publish.jsr',
  'targets.python.publish.pypi',
  'targets.python.publish.pypi.auth_method',
  'targets.python.publish.pypi.package_name',
  'targets.python.publish.pypi.release_environment',
];

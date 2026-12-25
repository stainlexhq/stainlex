// Writes `dist/package.json`, the manifest of the package as published from `dist`: the entry points are
// relative to `dist`, the build-only fields are left out, and the `link:` dependency on the SDK, which only
// resolves inside the repository, becomes the SDK's own version.
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const sdkVersion = JSON.parse(readFileSync(join(root, '..', '..', 'package.json'), 'utf8')).version;

const dependencies = Object.fromEntries(
  Object.entries(manifest.dependencies).map(([name, range]) => [
    name,
    range.startsWith('link:') ? sdkVersion : range,
  ]),
);
const withoutDist = (path) => path.replace(/^dist\//, '');

const published = {
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  license: manifest.license,
  type: manifest.type,
  main: withoutDist(manifest.main),
  types: withoutDist(manifest.types),
  bin: Object.fromEntries(
    Object.entries(manifest.bin).map(([name, path]) => [name, withoutDist(path)]),
  ),
  dependencies,
  optionalDependencies: manifest.optionalDependencies,
};

writeFileSync(join(root, 'dist', 'package.json'), `${JSON.stringify(published, null, 2)}\n`);

// Writes the versions that are installed for the server into a `yarn.lock` in the given folder. npm takes its versions from
// that file when a folder has no lockfile of npm's own, so it installs there what this repository's lockfile chose,
// whichever package manager wrote it, and not what is newest today.
// Usage: node scripts/lock-installed.cjs <folder>
const { existsSync, readFileSync, realpathSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const readManifest = (folder) => JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));

/** Finds a package as Node does from a folder: in the nearest `node_modules` that has it. */
function findInstalled(folder, name) {
  const candidate = join(folder, 'node_modules', name);
  if (existsSync(join(candidate, 'package.json'))) {
    return realpathSync(candidate);
  }
  return dirname(folder) === folder ? undefined : findInstalled(dirname(folder), name);
}

const entries = new Map();
const visited = new Set();

/** Records what a package's dependencies resolved to, and theirs. One that is not installed is optional. */
function visit(folder) {
  if (visited.has(folder)) {
    return;
  }
  visited.add(folder);
  const { dependencies, optionalDependencies, peerDependencies } = readManifest(folder);
  for (const [name, range] of Object.entries({
    ...peerDependencies,
    ...optionalDependencies,
    ...dependencies,
  })) {
    const installed = findInstalled(folder, name);
    if (installed === undefined) {
      continue;
    }
    const manifest = readManifest(installed);
    const key = `${name}@${range}`;
    // The SDK is linked from this repository, and its tarball is installed by its path.
    if (!/^(?:link|file|workspace):/.test(range) && !entries.has(key)) {
      const file = `${manifest.name.split('/').at(-1)}-${manifest.version}.tgz`;
      entries.set(
        key,
        `${JSON.stringify(key)}:\n  version "${manifest.version}"\n  resolved "https://registry.npmjs.org/${manifest.name}/-/${file}"\n`,
      );
    }
    visit(installed);
  }
}

visit(realpathSync(join(__dirname, '..')));
const text = [...entries.keys()].sort().map((key) => entries.get(key));
writeFileSync(join(process.argv[2], 'yarn.lock'), ['# yarn lockfile v1\n', ...text].join('\n'));

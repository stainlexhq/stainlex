// Run by `prepack` and `postpack`: the package links the SDK it serves (`link:../..`), which only resolves
// inside the repository. `pin` writes the SDK's own version in its place for the packed package, and
// `restore` puts `package.json` back as it was. `pin` takes the specifier to write in place of the link, and
// the SDK's version when it is given none.
const { copyFileSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const manifestPath = join(root, 'package.json');
const backupPath = join(root, 'package.json.unpinned');
const mode = process.argv[2];

if (mode === 'pin') {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const sdkVersion = JSON.parse(readFileSync(join(root, '..', '..', 'package.json'), 'utf8')).version;
  copyFileSync(manifestPath, backupPath);
  for (const [name, range] of Object.entries(manifest.dependencies)) {
    if (range.startsWith('link:')) {
      manifest.dependencies[name] = process.argv[3] ?? sdkVersion;
    }
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
} else if (mode === 'restore') {
  copyFileSync(backupPath, manifestPath);
  rmSync(backupPath);
} else {
  throw new Error('usage: pin-sdk-version.cjs pin|restore');
}

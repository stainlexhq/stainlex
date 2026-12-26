// Fills `publish/`, the complete package that `npm publish`, `npm pack` and `scripts/pack-bundle` work from: what
// `files` lists, the README, the SDK's licence, and a `package.json` that names the plain version of the SDK. The
// `package.json` beside it links the SDK of this repository, which exists nowhere else, so it is never published.
const {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const sdkRoot = join(root, '..', '..');
const publishFolder = join(root, 'publish');
const readManifest = (folder) => JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));

const manifest = readManifest(root);
if (!existsSync(join(root, manifest.main))) {
  throw new Error(`${manifest.main} is missing. Run \`bash ./build\`, which compiles the server first.`);
}
const sdk = readManifest(sdkRoot);
// One version for both, whatever the release moved: the server depends on exactly this SDK.
manifest.version = sdk.version;
manifest.dependencies[sdk.name] = sdk.version;
// npm compares the repository with the one that publishes. The SDK's is written in either form npm allows.
if (!manifest.repository && sdk.repository) {
  const repository =
    typeof sdk.repository === 'string' ? { type: 'git', url: sdk.repository } : sdk.repository;
  const directory = [repository.directory, 'packages/mcp-server'].filter(Boolean).join('/');
  manifest.repository = { ...repository, directory };
}
// The server goes where the SDK goes, and is never more public than it. That the SDK may be public says nothing of an SDK
// that npm has already, so `bin/publish-npm` asks npm before it publishes a new server.
const { access, ...sdkPublishConfig } = sdk.publishConfig ?? {};
const publishConfig = { ...sdkPublishConfig, ...manifest.publishConfig };
if (access === 'restricted') {
  publishConfig.access = access;
}
if (Object.keys(publishConfig).length > 0) {
  manifest.publishConfig = publishConfig;
}
for (const name of ['private', 'scripts', 'devDependencies']) {
  delete manifest[name];
}

rmSync(publishFolder, { recursive: true, force: true });
mkdirSync(publishFolder);
for (const path of ['README.md', ...manifest.files].filter((path) => existsSync(join(root, path)))) {
  cpSync(join(root, path), join(publishFolder, path), { recursive: true });
}
for (const name of readdirSync(sdkRoot).filter((name) => /^LICENSE(?:\.|$)/.test(name))) {
  cpSync(join(sdkRoot, name), join(publishFolder, name));
}
writeFileSync(join(publishFolder, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
// `scripts/pack-bundle` takes the bundle's manifest from here. npm does not publish it: `files` does not list it.
const bundleManifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
writeFileSync(
  join(publishFolder, 'manifest.json'),
  `${JSON.stringify({ ...bundleManifest, version: sdk.version }, null, 2)}\n`,
);

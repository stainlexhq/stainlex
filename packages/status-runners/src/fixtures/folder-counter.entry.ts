import process from 'node:process';

import { FolderPublishTarget } from '../services/folder.publish-target.js';

/** Run as `node <bundle> <folder> <updates>`: adds one to `publish.json` that often, as a publisher commits. */
const [folder = '', updates = '0'] = process.argv.slice(2);
const target = new FolderPublishTarget(folder);
let remaining = Number(updates);

while (remaining > 0) {
  const current = await target.read('publish.json');
  const next = new TextEncoder().encode(String(Number(current?.text) + 1));
  const entityTag = await target.write('publish.json', next, {
    contentType: 'application/json',
    cacheControl: 'no-store',
    ifMatch: current?.entityTag ?? '',
  });
  remaining -= entityTag === null ? 0 : 1;
}

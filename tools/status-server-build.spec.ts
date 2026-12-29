import { readdirSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const packageDirectory = fileURLToPath(new URL('../packages/status-server/', import.meta.url));

/** Finds the files of `src/browser` that the server's own code imports, as `tsconfig.build.json` lists them. */
function listSharedBrowserFiles(): string[] {
  const serverFiles = readdirSync(`${packageDirectory}src`, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split(sep).join('/'))
    .filter((path) => path.endsWith('.ts') && !/^browser\/|\.spec(-support)?\.ts$/u.test(path));
  const names = serverFiles.flatMap((path) =>
    [
      ...readFileSync(`${packageDirectory}src/${path}`, 'utf8').matchAll(
        /from '(?:\.{1,2}\/)+browser\/([\w-]+)\.js'/gu,
      ),
    ].map((match) => `src/browser/${match[1] ?? ''}.ts`),
  );
  return [...new Set(names)].sort();
}

describe('the build of the status page server', () => {
  it('has every file that the server shares with the browser', () => {
    const { files } = JSON.parse(
      readFileSync(`${packageDirectory}tsconfig.build.json`, 'utf8'),
    ) as { files: string[] };
    expect(files).toEqual(listSharedBrowserFiles());
  });
});

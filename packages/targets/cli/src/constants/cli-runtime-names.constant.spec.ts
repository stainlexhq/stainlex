import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { reservedFileStems, reservedGoVariables } from './cli-runtime-names.constant.js';

const packageDirectory = new URL('../../runtime/pkg/cmd/', import.meta.url);

/** The names a Go file declares at its top level, those inside `const (` and `var (` blocks included. */
function listDeclaredNames(source: string): string[] {
  const single = [...source.matchAll(/^(?:func|const|var|type) (\w+)/gmu)];
  const grouped = [...source.matchAll(/^(?:const|var|type) \(\n([^]*?)^\)/gmu)].flatMap(
    ([, block = '']) => [...block.matchAll(/^\t(\w+)/gmu)],
  );
  return [...single, ...grouped].map(([, name = '']) => name);
}

describe('the names of the fixed CLI runtime', () => {
  const files = readdirSync(fileURLToPath(packageDirectory)).filter(
    (name) => name.endsWith('.go') && !name.endsWith('_test.go'),
  );

  it('reserves every file and every unexported name of package cmd', () => {
    expect(files).toEqual([
      'cmdutil.go',
      'cmdutil_save.go',
      'cmdutil_unix.go',
      'cmdutil_windows.go',
      'flagoptions.go',
      'suggest.go',
    ]);
    for (const file of files) {
      expect(reservedFileStems).toContain(file.replace('.go', ''));
      const names = listDeclaredNames(readFileSync(new URL(file, packageDirectory), 'utf8'));
      expect(names.length).toBeGreaterThan(0);
      expect(reservedGoVariables).toEqual(
        expect.arrayContaining(names.filter((name) => /^[a-z]/u.test(name))),
      );
    }
  });
});

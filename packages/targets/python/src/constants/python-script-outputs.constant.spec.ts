import { isScriptOutput } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { pythonScriptOutputs } from './python-script-outputs.constant.js';

describe('pythonScriptOutputs (R90)', () => {
  it('names what the scripts write, and none of the files a user may put beside it', () => {
    const patterns = pythonScriptOutputs;
    const scriptFiles = [
      '.venv/bin/python',
      'uv.lock',
      'requirements.lock',
      '.ruff_cache/0.9/x',
      '.mypy_cache/x.json',
      '.pytest_cache/README.md',
      'src/acme/__pycache__/x.cpython-312.pyc',
      'dist/acme-1.0.0.tar.gz',
      '.stdy.log',
    ];
    const userFiles = [
      'src/acme/__pycache__/notes.md',
      'src/acme/dist/custom.py',
      'src/acme/uv.lock',
      'uv.lock/notes.md',
    ];

    expect(
      [...scriptFiles, ...userFiles].filter((path) =>
        isScriptOutput({ path, isDirectory: false, isLink: false }, patterns),
      ),
    ).toEqual(scriptFiles);
  });
});

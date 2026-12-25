import { describe, expect, it } from 'vitest';

import { GoModuleFilesService } from './go-module-files.service.js';

const service = new GoModuleFilesService();
const sdk = 'github.com/acme/acme-cli-go';
const goMod = [
  'module github.com/acme/acme-cli',
  '',
  'go 1.24.4',
  '',
  'require (',
  `\t${sdk} v1.2.3 // the SDK`,
  '\tgithub.com/tidwall/gjson v1.18.0',
  ')',
  '',
].join('\n');
const goSum = [
  `${sdk} v1.2.3 h1:old=`,
  `${sdk} v1.2.3/go.mod h1:oldmod=`,
  'github.com/tidwall/gjson v1.18.0 h1:g=',
  'github.com/tidwall/gjson v1.18.0/go.mod h1:gm=',
  '',
].join('\n');

describe('GoModuleFilesService (F38, M10 task 833)', () => {
  it('reads the module and what it requires, and no replacement', () => {
    const replaced = `${goMod}\nreplace (\n\tgithub.com/x/y v1.0.0 => ../y\n)\nrequire example.com/z v0.1.0\n`;

    expect(service.readModulePath(goMod)).toBe('github.com/acme/acme-cli');
    expect(service.listRequirements(replaced)).toEqual([
      { path: sdk, version: 'v1.2.3' },
      { path: 'github.com/tidwall/gjson', version: 'v1.18.0' },
      { path: 'example.com/z', version: 'v0.1.0' },
    ]);
  });

  it('writes the sdk go.sum lines', () => {
    const release = { path: sdk, version: 'v1.3.0' };
    const lines = [`${sdk} v1.3.0 h1:new=`, `${sdk} v1.3.0/go.mod h1:newmod=`];
    const [mod, sum] = service.raiseRequirement(goMod, goSum, release, lines);

    expect(mod).toEqual({ path: 'go.mod', content: goMod.replace('v1.2.3 //', 'v1.3.0 //') });
    expect(sum?.content).toBe(goSum.replaceAll('v1.2.3', 'v1.3.0').replaceAll('old', 'new'));
  });

  it('puts the lines in the order go mod tidy has, where there were none', () => {
    const third = goSum.split('\n').slice(2).join('\n');
    const release = { path: 'github.com/zed/sdk', version: 'v1.0.0' };
    const [, last] = service.raiseRequirement(goMod, third, release, [
      'github.com/zed/sdk v1.0.0 h1:z=',
    ]);
    const [, first] = service.raiseRequirement(goMod, third, { path: sdk, version: 'v1.0.0' }, [
      `${sdk} v1.0.0 h1:a=`,
    ]);

    expect(last?.content).toBe(`${third}github.com/zed/sdk v1.0.0 h1:z=\n`);
    expect(first?.content).toBe(`${sdk} v1.0.0 h1:a=\n${third}`);
  });

  it('moves the module and its own imports only', () => {
    const from = 'github.com/acme/acme-cli';
    const files = [
      { path: 'go.mod', content: goMod },
      {
        path: 'cmd/acme/main.go',
        content: `import (\n\t"${from}/pkg/cmd"\n\t"${sdk}"\n)\n// see https://${from}/issues\n`,
      },
      {
        path: 'README.md',
        content: `go install '${from}/cmd/acme@latest'\nhttps://${from}/issues\n[code](https://${from}/cmd/x)\n`,
      },
      { path: 'pkg/cmd/other.go', content: `import "${sdk}/option"\n` },
    ];
    const moved = service.moveModule(files, from, `${from}/v2`);

    expect(moved.map(({ path }) => path)).toEqual(['go.mod', 'cmd/acme/main.go', 'README.md']);
    expect(moved[0]?.content).toBe(goMod.replace('/acme-cli\n', '/acme-cli/v2\n'));
    expect(moved[1]?.content).toBe(
      `import (\n\t"${from}/v2/pkg/cmd"\n\t"${sdk}"\n)\n// see https://${from}/issues\n`,
    );
    expect(moved[2]?.content).toBe(
      `go install '${from}/v2/cmd/acme@latest'\nhttps://${from}/issues\n[code](https://${from}/cmd/x)\n`,
    );
    expect(service.moveModule(moved, from, `${from}/v2`).map(({ path }) => path)).toEqual([]);
  });

  it('says why nobody could install the module', () => {
    expect(service.findInstallProblem(goMod, goSum)).toBeNull();
    expect(service.findInstallProblem(`${goMod}// a => b\n`, goSum)).toBeNull();
    expect(service.findInstallProblem(goMod, '')).toContain(`no line for ${sdk} v1.2.3`);
    expect(service.findInstallProblem(`${goMod}\nreplace ${sdk} => ../go\n`, goSum)).toContain(
      'replaces a module',
    );
  });
});

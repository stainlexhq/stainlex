import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { YamlSourceService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { renderAgentSkill } from '../apps/cli/tools/agent-skill-render.mjs';
import { cliCommandGroups } from '../apps/cli/src/constants/cli-command-groups.constant.js';
import { stainlexVersion } from '../packages/core/src/constants/stainlex-version.constant.js';
import { ExtraFilesUpdaterService, ReleaseJsonService } from '../packages/release/src/index.js';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const generator = join(repositoryRoot, 'apps', 'cli', 'tools', 'generate-agent-skill.mjs');
const skillPath = 'skills/stainlex/SKILL.md';
const skill = renderAgentSkill(cliCommandGroups, stainlexVersion);
const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-agent-skill-spec-'));

/** How one tool script ended. */
interface IScriptRun {
  readonly status: number | null;
  readonly output: string;
}

/** Runs a tool script as the gate does, in its own process, without blocking the test worker. */
async function runScript(script: string, ...scriptArguments: string[]): Promise<IScriptRun> {
  const child = spawn(process.execPath, [script, ...scriptArguments]);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
  }
  await once(child, 'close');
  return { status: child.exitCode, output };
}

/** Runs the generator against a throwaway repository. */
function runGenerator(...extraArguments: string[]): Promise<IScriptRun> {
  return runScript(generator, '--root', temporaryRoot, ...extraArguments);
}

describe('the agent skill', () => {
  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('lists every group and its commands', () => {
    for (const group of cliCommandGroups) {
      const line = skill.split('\n').find((text) => text.startsWith(`- **${group.name}**`)) ?? '';
      const paths = group.commands.filter(({ effect }) => effect !== null).map(({ path }) => path);

      expect([...line.matchAll(/`stainlex ([^`]+)`/gu)].map(([, path]) => path)).toEqual(paths);
    }
  });

  it('opens with a name and a description an agent can match', () => {
    const [, name, description = ''] =
      /^---\nname: (.+)\ndescription: (.+)\n---\n/u.exec(skill) ?? [];

    expect(name).toBe('stainlex');
    expect(description).toContain('Use ');
    expect(description.length).toBeLessThan(1024);
    expect(skill).toContain('stainlex <command> --help');
  });

  it('is current against the registry', () => {
    expect(readFileSync(join(repositoryRoot, skillPath), 'utf8')).toBe(skill);
  });

  it('names no hosted Stainless identifier', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'hosted-'));
    writeFileSync(join(directory, 'SKILL.md'), skill);
    const checker = join(repositoryRoot, 'tools', 'check-no-hosted-stainless.mjs');
    const run = await runScript(checker, '--sdk-output', '--root', directory);

    expect(skill).not.toBe('');
    expect(run.status, run.output).toBe(0);
  });

  it('stays current after release-please bumps the version', () => {
    const config = readFileSync(join(repositoryRoot, 'release-please-config.json'), 'utf8');
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const updater = new ExtraFilesUpdaterService(new ReleaseJsonService(), new YamlSourceService());

    expect(config).toContain(`"${skillPath}"`);
    expect(updater.update(skillPath, skill, '9.8.7', collector)).toBe(
      renderAgentSkill(cliCommandGroups, '9.8.7'),
    );
    expect(renderAgentSkill(cliCommandGroups, '9.8.7')).not.toContain(stainlexVersion);
    expect(collector.list()).toEqual([]);
  });

  it('fails --check on a missing or changed skill, changing nothing', async () => {
    const file = join(temporaryRoot, ...skillPath.split('/'));
    const missingRun = await runGenerator('--check');
    expect(missingRun.status).toBe(1);
    expect(missingRun.output).toContain(`${skillPath}: stale or missing`);

    cpSync(join(repositoryRoot, skillPath), file, { recursive: true });
    expect((await runGenerator('--check')).status).toBe(0);
    writeFileSync(file, `${skill}drift\n`);
    expect((await runGenerator('--check')).status).toBe(1);
    expect(readFileSync(file, 'utf8')).toContain('drift');
    expect((await runGenerator()).status).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(skill);
  }, 180_000);
});

#!/usr/bin/env node
// Generates the agent skill, `skills/stainlex/SKILL.md`, from the CLI's command registry (agent-skill-render.mjs).
// `--check` (run by `pnpm harness`) writes nothing and exits 1 when the file is stale or missing.
//
// Usage: node apps/cli/tools/generate-agent-skill.mjs [--check] [--root <dir>]
//   --check  change nothing; exit 1 when the skill is stale
//   --root   the repository whose skill is written (default: this repository)

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { renderAgentSkill } from './agent-skill-render.mjs';
import { loadCommandDocs } from './load-command-docs.mjs';

const skillPath = 'skills/stainlex/SKILL.md';
const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));
const { values } = parseArgs({
  options: { check: { type: 'boolean' }, root: { type: 'string' } },
});
const file = join(resolve(values.root ?? repositoryRoot), ...skillPath.split('/'));
const { groups, mcpDocs } = await loadCommandDocs();
const skill = renderAgentSkill(groups, mcpDocs.version);
const isStale = !existsSync(file) || (await readFile(file, 'utf8')) !== skill;

if (values.check === true && isStale) {
  console.log(
    `${skillPath}: stale or missing against the CLI\nRun \`pnpm docs:skill\` and commit the result.`,
  );
  process.exit(1);
}
if (isStale) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, skill);
}
console.log(isStale ? `${skillPath} written.` : `${skillPath} is current.`);

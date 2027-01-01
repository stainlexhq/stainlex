import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const guideFolder = 'docs/cli/guides';

const pages = [
  ...readdirSync(join(repositoryRoot, guideFolder))
    .filter((name) => /^status-page-.*\.md$/u.test(name))
    .map((name) => `${guideFolder}/${name}`),
  'docs/cli/quickstarts/status-page.md',
  'docs/cli/quickstarts/migrate-from-statuspage.md',
  'docs/cli/quickstarts/migrate-from-instatus.md',
  'docs/agents/status.md',
];

/** What PowerShell reads in another way than a Unix shell, once the prompt is gone. */
const unixOnly = /^export |^curl | && | > |\$[({A-Z]/mu;

/** The blocks of commands of a page: the language, and the text without its prompts. */
function readCommandBlocks(page: string): string[][] {
  const text = readFileSync(join(repositoryRoot, page), 'utf8');
  return [...text.matchAll(/^ *```(\w+)\n(.*?)^ *```$/gmsu)]
    .filter(([, language = '']) => ['sh', 'powershell'].includes(language))
    .map(([, language = '', body = '']) => [language, body.replaceAll(/^ *(?:\$ )?/gmu, '')]);
}

describe('the commands of the status page guides (F50, task 1743)', () => {
  it.each(pages)(
    'are each on one line in %s, as Bash and PowerShell break a line differently',
    (page) => {
      const broken = readCommandBlocks(page).flatMap(([, body = '']) =>
        body.split('\n').filter((line) => /[\\`]\s*$/u.test(line)),
      );
      expect(broken).toEqual([]);
    },
  );

  it.each(pages)('are shown for PowerShell too in %s where it needs another text', (page) => {
    const blocks = readCommandBlocks(page);
    const missing = blocks.filter(
      ([language, body = ''], place) =>
        language === 'sh' && unixOnly.test(body) && blocks[place + 1]?.[0] !== 'powershell',
    );
    expect(missing).toEqual([]);
  });
});

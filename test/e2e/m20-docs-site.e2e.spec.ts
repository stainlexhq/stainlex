import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import { replaceOnce } from '../support/replace-once.mjs';
import { DocsBrowser } from './docs-browser.ts';
import {
  countInternalLinks,
  findBrokenLinks,
  type IBuiltSite,
  listForeignLoads,
  listRootRelativeLinks,
  readBuiltSite,
} from './docs-link-check.ts';
import {
  environment,
  isCi,
  repositoryRoot,
  requireSeededStore,
  runFile,
  storeDirectory,
} from './docs-site-e2e-support.ts';
import { findBrowser } from './headless-browser.ts';
import {
  addSeedLockfile,
  buildDocsModel,
  docsFixtureNames,
  type IDocsCliRun,
  type IDocsProject,
  type IExpectedPage,
  listExpectedPages,
  readSdkJson,
  readSpecText,
  removeDocsProject,
  runDocsCli,
  sdkLanguages,
  stageDocsProject,
  startDenyAllProxy,
} from './m20-docs-proof-support.ts';

/**
 * M20 task 1564 (F45 acceptances 1, 2 and 5): the docs site of three real APIs, built by the real `stainlex build`
 * from the seeded packages, under `/docs`, behind a proxy that refuses everything.
 */

const skipUnseeded = storeDirectory === undefined && !isCi;

/** Why the suites are skipped, in their names, so that a report of a skipped run says it. */
const skipReason = skipUnseeded ? ' (skipped: pnpm_config_store_dir names no seeded store)' : '';

/** What the site documents: every SDK language and HTTP. */
const siteLanguages = [...sdkLanguages, 'http'];

/** The base path the sites are built for. */
const docsBase = '/docs';

/** One or two site builds of a real API, on a loaded machine. */
const buildTimeoutMs = 1_800_000;

/** Lists a report's Errors as text, so that a failure names them. */
function listErrors({ report }: IDocsCliRun): string[] {
  return report.diagnostics
    .filter(({ severity }) => severity === DiagnosticSeverity.error)
    .map(({ code, message }) => `${code}: ${message}`);
}

/** The path of a reference page below the site's root. */
function toSitePath({ path }: IExpectedPage): string {
  return path === '' ? 'api' : `api/${path}`;
}

/**
 * Scans a folder for the names of Stainless's hosted services and packages, with the harness's own list.
 *
 * @throws {Error} with each hit, as the tool then exits 1.
 */
function scanForHostedNames(directory: string): string {
  return execFileSync(
    process.execPath,
    [
      join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs'),
      '--root',
      directory,
      '--sdk-output',
    ],
    { encoding: 'utf8' },
  );
}

describe.skipIf(skipUnseeded).each(docsFixtureNames)(
  `the built docs site of %s${skipReason}`,
  (name) => {
    let project: IDocsProject;
    let model: ISdkModel;
    let pages: IExpectedPage[];
    let run: IDocsCliRun;
    let requests: readonly string[] = [];
    /** The site under `/docs`. */
    let site: IBuiltSite;
    /** The same site at the root of its host; petstore's only, as one API shows what the base changes. */
    let rootSite: IBuiltSite | undefined;

    beforeAll(async () => {
      requireSeededStore();
      project = stageDocsProject(name);
      model = await buildDocsModel(project);
      pages = listExpectedPages(model, siteLanguages);
      addSeedLockfile(project.sitePath);
      const dist = join(project.sitePath, 'dist');
      if (name === 'petstore-v3') {
        expect(listErrors(await runDocsCli(project, ['build', '--target', 'docs']))).toEqual([]);
        rootSite = readBuiltSite(dist);
      } else {
        await runDocsCli(project, ['build', '--target', 'docs', '--skip-tests']);
      }
      const configPath = join(project.sitePath, 'astro.config.mjs');
      writeFileSync(
        configPath,
        replaceOnce(readFileSync(configPath, 'utf8'), "// base: '/docs',", `base: '${docsBase}',`),
      );
      const proxy = await startDenyAllProxy();
      try {
        run = await runDocsCli(project, ['build', '--target', 'docs'], proxy.environment);
        requests = [...proxy.requests];
        // Positive control: a request made in this environment reaches the proxy.
        await runFile(
          process.execPath,
          ['-e', "fetch('http://control.invalid/').catch(() => undefined)"],
          { env: { ...environment, ...proxy.environment } },
        );
        expect(proxy.requests).toHaveLength(requests.length + 1);
      } finally {
        await proxy.close();
      }
      site = readBuiltSite(dist);
    }, buildTimeoutMs);

    afterAll(() => {
      removeDocsProject(project);
    });

    it('is built and checked from the seeded packages, with no request made', () => {
      expect(listErrors(run)).toEqual([]);
      expect(run.exitCode).toBe(0);
      expect(run.report.writtenTargets.map(({ target }) => target)).toEqual(['docs']);
      // The site was installed, built and verified: only a missing PowerShell 7 may be reported.
      expect(
        run.report.diagnostics.filter(
          ({ code, message }) => code.startsWith('Toolchain/') && !message.includes('pwsh'),
        ),
      ).toEqual([]);
      expect(requests).toEqual([]);
    });

    it('has a route for every model method in every language', () => {
      const missing = pages.filter((page) => !site.files.has(`${toSitePath(page)}/index.html`));

      expect(missing).toEqual([]);
      expect(pages.filter(({ methodName }) => methodName !== undefined).length).toBeGreaterThan(
        siteLanguages.length * 10,
      );
      // And no page the model does not ask for.
      const expected = new Set(pages.map((page) => `${toSitePath(page)}/index.html`));
      expect(
        [...site.pages.keys()].filter((path) => path.startsWith('api/') && !expected.has(path)),
      ).toEqual([]);
    });

    it('has a Markdown twin of every page, and lists every page in llms.txt', () => {
      const twins = pages.flatMap((page) => [
        `${toSitePath(page)}.md`,
        `${toSitePath(page)}/index.md`,
      ]);
      expect(twins.filter((path) => !site.files.has(path))).toEqual([]);
      expect(site.files.has('index.md')).toBe(true);

      const llms = site.markdown.get('llms.txt') ?? '';
      // The HTTP pages are listed one by one; each SDK language by its overview, which leads to the same pages.
      const listed = pages.filter(({ language, path }) => language === 'http' || path === language);
      expect(
        listed.filter((page) => !llms.includes(`](${docsBase}/${toSitePath(page)}/index.md)`)),
      ).toEqual([]);
    });

    it('shows the sample of sdk.json on every method page and its twin', () => {
      const { snippets } = readSdkJson(project);
      const samples = sdkLanguages.flatMap((language) =>
        Object.entries(snippets[`${language}.default`] ?? {}).flatMap(([stainlessPath, set]) =>
          set.default === undefined
            ? []
            : [{ path: toMethodPath(language, stainlessPath), sample: set.default.content }],
        ),
      );
      expect(samples.length).toBeGreaterThan(0);

      const withoutWhitespace = (text: string): string => text.replace(/\s+/gu, '');
      const missing = samples.filter(({ path, sample }) => {
        const code = (site.pages.get(`${path}/index.html`) ?? [])
          .filter(({ tag }) => tag === 'pre')
          .map(({ text }) => withoutWhitespace(text));
        return (
          !code.includes(withoutWhitespace(sample)) ||
          site.markdown.get(`${path}.md`)?.includes(sample) !== true
        );
      });
      expect(missing).toEqual([]);
    });

    it('finds no broken internal link with base /docs', () => {
      expect(countInternalLinks(site)).toBeGreaterThan(pages.length);

      const foreignTargets = listRootRelativeLinks(readSpecText(name));
      expect(findBrokenLinks(site, docsBase, foreignTargets)).toEqual([]);
      if (rootSite !== undefined) {
        expect(findBrokenLinks(rootSite, '', foreignTargets)).toEqual([]);
      }
    });

    it('names no @stainless package or hosted host, and loads nothing from another host', () => {
      // The first call skips `dist/`, as it does in an SDK, so the built site is scanned by itself.
      const clean = /^No hosted-Stainless identifiers/u;
      expect(scanForHostedNames(project.sitePath)).toMatch(clean);
      expect(scanForHostedNames(join(project.sitePath, 'dist'))).toMatch(clean);
      expect(listForeignLoads(site)).toEqual([]);
    });

    // The browser reads one site: its behaviour is the runtime's, and does not depend on the API.
    it.runIf(name === 'petstore-v3')(
      'searches in the language of the page, and switches a method page to another language',
      async ({ skip }) => {
        const browserPath = findBrowser();
        if (browserPath === null && !isCi) {
          skip(
            'no Chrome or Edge on this machine: the search and the language switch were not run',
          );
        }
        expect(browserPath).not.toBeNull();
        const browser = await DocsBrowser.open(
          browserPath ?? '',
          join(project.sitePath, 'dist'),
          docsBase,
          join(project.root, 'browser'),
        );
        try {
          const page = `${docsBase}/api/python/resources/store/subresources/orders/methods/create/`;
          await browser.goTo(page);
          await browser.evaluate("document.querySelector('button[data-open-modal]').click()");
          const input = "document.querySelector('#starlight__search input[type=text]')";
          await browser.waitFor(input);
          await browser.evaluate(
            `${input}.value = 'order'; ${input}.dispatchEvent(new Event('input', { bubbles: true }))`,
          );
          const results =
            "[...document.querySelectorAll('#starlight__search .pagefind-ui__result-link')].map((link) => new URL(link.href).pathname)";
          const pythonFilter =
            "document.querySelector('#starlight__search input[name=language][value=python]')";
          await browser.waitFor(`${pythonFilter}?.checked && ${results}.length > 0`);
          await browser.waitFor(`${results}.every((path) => path.includes('/api/python/'))`);

          // The reader takes the filter off, and the other languages come back.
          await browser.evaluate(`${pythonFilter}.click()`);
          await browser.waitFor(`${results}.some((path) => !path.includes('/api/python/'))`);

          await browser.goTo(page);
          await browser.evaluate(
            "[...document.querySelectorAll('nav[aria-label=Language] a')].find((link) => link.textContent.trim() === 'Go').click()",
          );
          await browser.waitFor(
            `location.pathname === '${page.replace('/python/', '/go/')}' && document.readyState === 'complete'`,
          );
          expect(
            await browser.evaluate<string>(
              "document.querySelector('nav[aria-label=Language] a[aria-current=page]').textContent.trim()",
            ),
          ).toBe('Go');
          expect(
            await browser.evaluate<string>("document.querySelector('main').textContent"),
          ).toContain('client.Store.Orders.New(');
        } finally {
          await browser.close();
        }
      },
      300_000,
    );
  },
);

/** Turns `(resource) store.orders > (method) create` into the path of its page in a language. */
function toMethodPath(language: string, stainlessPath: string): string {
  const [, resources = '', method = ''] =
    /^\(resource\) (.+) > \(method\) (.+)$/u.exec(stainlessPath) ?? [];
  const [first = '', ...below] = resources.split('.');
  return [
    'api',
    language,
    'resources',
    first,
    ...below.flatMap((resource) => ['subresources', resource]),
    'methods',
    method,
  ].join('/');
}

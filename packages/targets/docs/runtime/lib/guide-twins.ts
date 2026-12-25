import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Turns a built HTML page into Markdown of its main content; `undefined` when the page has none. */
export type PageConverter = (html: string) => string | undefined | Promise<string | undefined>;

/** The directories under `dist/` that hold no guide: Astro's assets and the search index. */
const ignoredDirectories = ['_astro', 'pagefind'];

/**
 * Lists the HTML pages under a directory, as paths relative to it with `/` separators.
 *
 * @param directory - the directory to walk.
 * @param prefix - the path below the root, for the recursion.
 * @returns the pages, sorted.
 */
function listHtmlPages(directory: string, prefix = ''): string[] {
  return readdirSync(join(directory, prefix), { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        return ignoredDirectories.includes(entry.name) ? [] : listHtmlPages(directory, relative);
      }
      return entry.name.endsWith('.html') ? [relative] : [];
    });
}

/**
 * Finds a page's slug from its HTML path: `guides/setup/index.html` and `guides/setup.html` are `guides/setup`;
 * the home page is the empty slug.
 *
 * @param htmlPath - the path relative to `dist/`.
 * @returns the slug.
 */
function toSlug(htmlPath: string): string {
  return htmlPath.replace(/(^|\/)index\.html$/u, '').replace(/\.html$/u, '');
}

/**
 * Writes a Markdown file unless one is already there, so a twin another plugin wrote wins.
 *
 * @param target - the file to write.
 * @param markdown - its content.
 */
function writeUnlessPresent(target: string, markdown: string): void {
  if (!existsSync(target)) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${markdown.trimEnd()}\n`);
  }
}

/**
 * Writes a Markdown twin of every guide page in a built site: `<slug>.md` and `<slug>/index.md` (the home page
 * `index.md` only). The reference is skipped, because it serves its own twins. Run in `astro:build:done`.
 *
 * @param distDirectory - the build output directory.
 * @param basePath - where the reference lives, for example `/api`.
 * @param convert - turns a page's HTML into Markdown.
 * @param warn - told, with the page's path, about a page that could not be converted; its twin is left out and the
 *   build goes on.
 */
export async function writeGuideTwins(
  distDirectory: string,
  basePath: string,
  convert: PageConverter,
  warn: (message: string) => void,
): Promise<void> {
  const referenceDirectory = basePath.replace(/^\//u, '');
  for (const htmlPath of listHtmlPages(distDirectory)) {
    const slug = toSlug(htmlPath);
    const isReference = slug === referenceDirectory || slug.startsWith(`${referenceDirectory}/`);
    if (isReference || htmlPath === '404.html') {
      continue;
    }
    let markdown: string | undefined;
    try {
      markdown = await convert(readFileSync(join(distDirectory, htmlPath), 'utf8'));
    } catch (error) {
      warn(
        `Docs: no Markdown twin for ${htmlPath}, which could not be converted: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    if (markdown === undefined) {
      continue;
    }
    writeUnlessPresent(
      join(distDirectory, slug === '' ? 'index.md' : `${slug}/index.md`),
      markdown,
    );
    if (slug !== '') {
      writeUnlessPresent(join(distDirectory, `${slug}.md`), markdown);
    }
  }
}

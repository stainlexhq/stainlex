/**
 * Test support (not shipped): a Node preload (`node --import <this file> apps/cli/dist/main.js build`) that makes the
 * built CLI treat the docs and OpenAPI targets as shipped, as they will be after M20 task 1568, so the proof of both
 * targets runs through the real `stainlex build`.
 *
 * @remarks
 * It changes one line of each writer's compiled file as Node loads it, and nothing on disk. It fails when that line
 * is not there, which is how task 1568 learns to delete this file. Only the CLI's own process gets it: the
 * variables a check command or the site's build inherits are untouched.
 */
import { registerHooks } from 'node:module';

/** The compiled writers whose target is still a preview. */
const previewWriterPattern =
  /\/packages\/targets\/(?:docs|openapi)\/dist\/services\/(?:docs|openapi)\.writer\.js$/u;

/** The release state as `tsc` writes it, and what the preload writes in its place. */
const previewState = 'releaseState = TargetReleaseState.preview;';
const shippedState = 'releaseState = TargetReleaseState.shipped;';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!previewWriterPattern.test(url)) {
      return loaded;
    }
    const source =
      typeof loaded.source === 'string'
        ? loaded.source
        : Buffer.from(loaded.source as Uint8Array).toString('utf8');
    if (!source.includes(previewState)) {
      throw new Error(
        `${url} is no preview any more: delete test/support/preview-targets-shipped.mts.`,
      );
    }
    return { ...loaded, source: source.replace(previewState, shippedState) };
  },
});

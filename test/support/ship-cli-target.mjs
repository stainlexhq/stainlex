/**
 * A preload (`node --import`) that runs the built `stainlex` with the CLI target shipped (M10 task 825).
 *
 * `stainlex build` skips a target whose writer is still a preview, and the CLI's stays one until task 831
 * changes that one property. Until then this makes the same change to the module as Node loads it, so the
 * end-to-end suites run the command a user will run, with its own checks, and nothing else is different.
 *
 * Task 831 deletes this file and its uses: once the property says `shipped`, the replacement below throws.
 */
import { registerHooks } from 'node:module';

/** The end of the CLI writer's address, in the package's build output. */
const writerUrlSuffix = '/packages/targets/cli/dist/services/cli.writer.js';

/** The property's initialiser, as compiled. */
const previewState = 'releaseState = TargetReleaseState.preview;';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.endsWith(writerUrlSuffix)) {
      return loaded;
    }
    const source = String(loaded.source);
    if (!source.includes(previewState)) {
      throw new Error(
        'The CLI writer is no longer a preview: delete test/support/ship-cli-target.mjs and its uses.',
      );
    }
    return {
      ...loaded,
      source: source.replace(previewState, 'releaseState = TargetReleaseState.shipped;'),
    };
  },
});

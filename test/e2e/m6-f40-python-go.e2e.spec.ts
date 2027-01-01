import { describeF40Acceptance } from './m6-f40-acceptance.js';
import { pythonAndGoF40Languages } from './m6-f40-languages.js';

/**
 * F40's acceptance 1 to 5 on Python and on Go: the description `m6-f40-action` runs on TypeScript,
 * with uv, pyright and Go offline on the seeded caches. In the `python-go` shard, which has them.
 */
pythonAndGoF40Languages.forEach(describeF40Acceptance);

import { afterEach, describe, expect, it, vi } from 'vitest';

import { writeNestedErrorApi } from '../../../../test/support/nested-error-api.mjs';
import { ErrorResponseService } from './error-response.service.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';
import { TypeReferenceService } from './type-reference.service.js';

/** Fifty methods with five errors each, on the schema of eight levels a build once took 45 s for (R76). */
const nestedErrorApi = writeNestedErrorApi(50, 8);

/** Has the model carry no error response, as before the docs showed them. */
function leaveErrorsOut(): void {
  vi.spyOn(ErrorResponseService.prototype, 'buildErrorResponses').mockReturnValue({
    errorResponses: [],
    undecidedResponse: null,
  });
}

/** Times the model build alone. */
async function timeBuild(): Promise<number> {
  const { specYaml, configYaml } = nestedErrorApi;
  return (await buildInlineSdkModel(specYaml, configYaml)).elapsedMs;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('what the docs cost an SDK build (R76)', () => {
  it('types no schema more for the declared errors', async () => {
    const { specYaml, configYaml } = writeNestedErrorApi(3, 4);
    const buildType = vi.spyOn(TypeReferenceService.prototype, 'buildType');
    await buildInlineSdkModel(specYaml, configYaml);
    const withErrors = buildType.mock.calls.length;
    buildType.mockClear();
    leaveErrorsOut();
    await buildInlineSdkModel(specYaml, configYaml);
    expect(withErrors).toBe(buildType.mock.calls.length);
  });

  it('takes no longer with them than a machine varies between two runs', async () => {
    const [without, withErrors]: [number[], number[]] = [[], []];
    for (let run = 0; run < 8; run += 1) {
      withErrors.push(await timeBuild());
      leaveErrorsOut();
      without.push(await timeBuild());
      vi.restoreAllMocks();
    }
    // Both take some 30 ms, where a ratio alone measures the machine; the fault took 45 s.
    expect(Math.min(...withErrors)).toBeLessThan(Math.min(...without) * 1.5 + 250);
  });
});

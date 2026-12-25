import sdkJson from '../sdk.json';
import type { IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';

/** The SDK document `stainlex build` wrote beside the runtime, typed as the runtime reads it. */
export const sdk: IDocsSdkJson = sdkJson;

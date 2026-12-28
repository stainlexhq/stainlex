import sdkJson from '../sdk.json';
import type { IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import { locateModels } from './model-locations.js';

/** The SDK document `stainlex build` wrote beside the runtime, typed as the runtime reads it. */
export const sdk: IDocsSdkJson = sdkJson;

/** Where the site shows each model, found once per build. */
export const modelLocations = locateModels(sdk);

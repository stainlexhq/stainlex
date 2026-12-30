import type { BuildService } from '../services/build.service.js';

/** Builds the SDK model without writing anything: what the monitor and Postman need of the generator. */
export type IModelInspector = Pick<BuildService, 'inspectModel'>;

import type { IApiModelSnapshot } from '../interfaces/i-api-model-snapshot.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';

/**
 * Turns the monitor's API model into the JSON a bundle carries, and back (F48, appendix B.2).
 *
 * @remarks
 * Pure and deterministic: the snapshot's key order is the model's, which the builder already fixes, so two builds of
 * the same inputs stringify to the same bytes (P3). Runs on Workers, so it uses no Node built-in.
 */
export class ApiModelSnapshotService {
  /**
   * Keeps the model and, of the spec, the documents a run reads (the typed document trimmed to its servers).
   *
   * @param apiModel - the model and spec a build produced.
   * @returns the snapshot, safe to pass to `JSON.stringify`.
   */
  toSnapshot(apiModel: IMonitorApiModel): IApiModelSnapshot {
    return {
      model: apiModel.model,
      bundledDocument: apiModel.spec.bundledDocument,
      document: {
        openapi: apiModel.spec.document.openapi,
        info: apiModel.spec.document.info,
        servers: apiModel.spec.document.servers,
      },
      openapiVersion: apiModel.spec.openapiVersion,
    };
  }

  /**
   * Rebuilds the API model from a decoded snapshot.
   *
   * @param snapshot - the snapshot, as `JSON.parse` returned it.
   * @returns the model and a spec whose `sourceFiles` are empty and whose positions answer `null` for every node.
   */
  fromSnapshot(snapshot: IApiModelSnapshot): IMonitorApiModel {
    return {
      model: snapshot.model,
      spec: {
        path: '',
        sourceFiles: [],
        bundledDocument: snapshot.bundledDocument,
        untransformedDocument: snapshot.bundledDocument,
        document: snapshot.document,
        positions: { positionOf: () => null, configOriginOf: () => null },
        openapiVersion: snapshot.openapiVersion,
      },
    };
  }
}

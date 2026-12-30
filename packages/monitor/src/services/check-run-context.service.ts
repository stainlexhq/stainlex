import type { IApiModelLoader } from '../interfaces/i-api-model-loader.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { ICheckRunContext } from '../interfaces/i-check-run-context.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IPreflightScope } from '../interfaces/i-preflight-scope.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import type { CheckPreflightService } from './check-preflight.service.js';
import type { RunDeadlineService } from './run-deadline.service.js';

/**
 * Builds what each check of a run is run with (F48, design §5 steps 2 and 4): its pre-flight, the environment and the
 * SDK model, which is loaded once and only if a check needs it.
 */
export class CheckRunContextService {
  /**
   * @param preflights - checks each check's environment and address before it runs.
   * @param apiModelLoader - loads the SDK model.
   * @param validatorSource - gives each response schema's validator.
   */
  constructor(
    private readonly preflights: CheckPreflightService,
    private readonly apiModelLoader: IApiModelLoader,
    private readonly validatorSource: ISchemaValidatorSource,
  ) {}

  /**
   * Pre-flights each check and builds its run context; every check shares the validator source and the run's one
   * lookup cache.
   *
   * @param selected - the checks to run.
   * @param load - the loaded directory, whose environments file the pre-flight reads.
   * @param request - the run's request: its environment and the SDK model's source.
   * @param deadline - when the run must stop its checks; `undefined` when its host sets no time limit.
   * @returns each check's context, in the order given.
   */
  async buildContexts(
    selected: readonly ILoadedCheck[],
    load: ICheckFileLoad,
    request: IMonitorRunRequest,
    deadline: RunDeadlineService | undefined,
  ): Promise<Map<ILoadedCheck, ICheckRunContext>> {
    const scope = await this.buildPreflightScope(selected, load, request);
    const schemaCache: ICheckRunContext['schemaCache'] = new Map();
    return new Map(
      selected.map((check) => [
        check,
        {
          preflight: this.preflights.preflight(check, scope),
          environment: scope.environment,
          environmentConfig: this.preflights.resolveEnvironmentConfig(check, scope),
          apiModel: scope.apiModel,
          validatorSource: this.validatorSource,
          schemaCache,
          deadline,
        },
      ]),
    );
  }

  /** The pre-flight's inputs, with the SDK model loaded once when a selected check needs it (design §5 step 2). */
  private async buildPreflightScope(
    selected: readonly ILoadedCheck[],
    load: ICheckFileLoad,
    request: IMonitorRunRequest,
  ): Promise<IPreflightScope> {
    const scope: IPreflightScope = {
      environment: request.environment,
      environmentName: request.environmentName,
      environmentsFile: load.environments,
      apiModel: null,
    };
    if (!selected.some((check) => this.preflights.requiresApiModel(check, scope))) {
      return scope;
    }
    return { ...scope, apiModel: await this.apiModelLoader.load(request.buildSource) };
  }
}

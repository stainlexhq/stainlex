import { runscopeNewerStepTypes } from '../constants/runscope-assertion-names.constant.js';
import { runscopeTemplateFunctionPattern } from '../constants/runscope-environment-names.constant.js';
import { RunscopeStepType } from '../enums/runscope-step-type.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IMonitorExtractionConfig } from '../interfaces/i-monitor-extraction-config.js';
import type { IMonitorRequestConfig } from '../interfaces/i-monitor-request-config.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { IRunscopeSubtestTarget } from '../interfaces/i-runscope-subtest-target.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { RunscopeAssertionMapperService } from './runscope-assertion-mapper.service.js';
import type { RunscopeExtractionMapperService } from './runscope-extraction-mapper.service.js';
import type { RunscopePayloadMapperService } from './runscope-payload-mapper.service.js';
import { RunscopeConditionMapperService } from './runscope-condition-mapper.service.js';
import { RunscopeSubtestMapperService } from './runscope-subtest-mapper.service.js';

/** The methods a request may use (appendix A.2). */
const requestMethods: ReadonlySet<string> = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

/** Each `RunscopeStepType` by its Runscope name. */
const stepTypesByName: ReadonlyMap<string, RunscopeStepType> = new Map(
  Object.values(RunscopeStepType).map((type) => [type, type]),
);

/** The pause lengths in seconds stainlex accepts (appendix A.2). */
const pauseSeconds = { min: 1, max: 180 };

/** Maps one Runscope step to a check-file step (mapping page section 1). */
export class RunscopeStepMapperService {
  /** Maps a subtest step to a `use` step; built here, as it needs only the item builder. */
  private readonly subtestMapper: RunscopeSubtestMapperService;

  /** Maps a condition step to a block; built here for the same reason. */
  private readonly conditionMapper: RunscopeConditionMapperService;

  /**
   * @param itemBuilder - builds the items.
   * @param payloadMapper - maps headers, query and body.
   * @param assertionMapper - maps the assertions.
   * @param extractionMapper - maps the extractions.
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly payloadMapper: RunscopePayloadMapperService,
    private readonly assertionMapper: RunscopeAssertionMapperService,
    private readonly extractionMapper: RunscopeExtractionMapperService,
  ) {
    this.subtestMapper = new RunscopeSubtestMapperService(itemBuilder);
    this.conditionMapper = new RunscopeConditionMapperService(itemBuilder);
  }

  /**
   * Maps a step. A `subtest` becomes a `use` step (`RunscopeSubtestMapperService`) and a `condition` a condition
   * block (`RunscopeConditionMapperService`); step types other than `request`, `pause`, `subtest` and `condition`
   * are `manual` and not written; so is a request that cannot be written. Script text is mapped by
   * `RunscopeScriptMapperService`.
   *
   * @param step - the Runscope step.
   * @param site - the step's site; its `stepIndex` is the step's index.
   * @param subtestTargets - each subtest's target by `test_uuid` (`IMappedBucket.subtestTargets`).
   * @returns the step, or `null` when the step is not written, with every finding.
   */
  mapStep(
    step: IRunscopeStep,
    site: IImportSite,
    subtestTargets: ReadonlyMap<string, IRunscopeSubtestTarget>,
  ): IMappedValue<IMonitorStepConfig> {
    const at = this.itemBuilder.child(site, 'step_type');
    const stepType = stepTypesByName.get(step.step_type);
    if (stepType === RunscopeStepType.request) {
      return this.mapRequestStep(step, site);
    }
    if (stepType === RunscopeStepType.pause) {
      return this.mapPause(step, site);
    }
    if (stepType === RunscopeStepType.subtest) {
      return this.subtestMapper.mapSubtest(step, site, subtestTargets);
    }
    if (stepType === RunscopeStepType.condition) {
      return this.conditionMapper.mapCondition(step, site, (embedded, embeddedSite) =>
        this.mapStep(embedded, embeddedSite, subtestTargets),
      );
    }
    return { value: null, items: [this.reportUnsupportedType(step.step_type, at)] };
  }

  private reportUnsupportedType(stepType: string, at: IImportSite): IImportItem {
    const action = 'Rebuild the step by hand, or run it in Runscope until it has an equivalent.';
    if (runscopeNewerStepTypes.has(stepType)) {
      return this.itemBuilder.manual(
        at,
        `The step type "${stepType}" is a newer type, UNCONFIRMED (step_type:${stepType}), and not supported in phase 1.`,
        action,
      );
    }
    const known = stepTypesByName.has(stepType);
    const reason = known
      ? `A ${stepType} step has no equivalent in phase 1.`
      : `The step type "${stepType}" is not on the mapping page.`;
    return this.itemBuilder.manual(at, reason, action);
  }

  private mapPause(step: IRunscopeStep, site: IImportSite): IMappedValue<IMonitorStepConfig> {
    const at = this.itemBuilder.child(site, 'duration');
    const { duration } = step;
    const isValid =
      duration !== undefined &&
      Number.isInteger(duration) &&
      duration >= pauseSeconds.min &&
      duration <= pauseSeconds.max;
    if (!isValid) {
      const reason = `The pause duration ${String(duration)} is missing or outside ${pauseSeconds.min} to ${pauseSeconds.max} whole seconds (step.field:duration is UNCONFIRMED).`;
      return {
        value: null,
        items: [this.itemBuilder.manual(at, reason, 'Set the pause by hand.')],
      };
    }
    const reason = `The pause is written as ${duration}s, the same wait. Runscope's limit is 1 to 180 s in the guide and 1 to 120 s in the API reference; stainlex accepts 1 to 180 s.`;
    const items = [this.itemBuilder.exact(at, reason), ...this.mapNote(step, site)];
    return { value: { pause: `${duration}s`, ...this.noteOf(step) }, items };
  }

  private mapRequestStep(step: IRunscopeStep, site: IImportSite): IMappedValue<IMonitorStepConfig> {
    const request = this.mapRequest(step, site);
    const assertions = this.mapAssertions(step, site);
    const extractions = this.mapExtractions(step, site);
    const items = [
      this.itemBuilder.exact(
        this.itemBuilder.child(site, 'step_type'),
        'A request step is a request step.',
      ),
      ...request.items,
      ...this.mapNote(step, site),
      ...assertions.items,
      ...extractions.items,
    ];
    if (request.value === null) {
      return { value: null, items };
    }
    return {
      value: {
        ...this.noteOf(step),
        request: request.value,
        ...(assertions.value !== null &&
          assertions.value.length > 0 && { assert: assertions.value }),
        ...(extractions.value !== null &&
          extractions.value.length > 0 && { extract: extractions.value }),
      },
      items,
    };
  }

  private mapRequest(step: IRunscopeStep, site: IImportSite): IMappedValue<IMonitorRequestConfig> {
    const target = this.mapMethodAndUrl(step, site);
    const headers = this.payloadMapper.mapStepHeaders(step, site);
    const query = this.payloadMapper.mapQuery(step.args, site);
    const body = this.payloadMapper.mapBody(step, site);
    const items = [
      ...target.items,
      ...headers.items,
      ...query.items,
      ...body.items,
      ...this.reportUnsupportedFields(step, site),
      ...this.reportTemplateFunctions(step, site),
    ];
    if (target.value === null) {
      return { value: null, items };
    }
    return {
      value: {
        ...target.value,
        ...headers.value,
        ...(query.value !== null && { query: query.value }),
        ...body.value,
      },
      items,
    };
  }

  private mapMethodAndUrl(
    step: IRunscopeStep,
    site: IImportSite,
  ): IMappedValue<Pick<IMonitorRequestConfig, 'method' | 'url'>> {
    const method = this.mapMethod(step.method, this.itemBuilder.child(site, 'method'));
    const url = this.mapUrl(step.url, this.itemBuilder.child(site, 'url'));
    const items = [...method.items, ...url.items];
    if (method.value === null || url.value === null) {
      return { value: null, items };
    }
    return { value: { method: method.value, url: url.value }, items };
  }

  private mapMethod(method: string | undefined, at: IImportSite): IMappedValue<string> {
    const upper = method?.toUpperCase();
    if (upper !== undefined && requestMethods.has(upper)) {
      return { value: upper, items: [this.itemBuilder.exact(at, `The method is ${upper}.`)] };
    }
    const reason = `The method "${String(method)}" is missing or not one of ${[...requestMethods].join(', ')}.`;
    return { value: null, items: [this.itemBuilder.manual(at, reason, 'Set the method by hand.')] };
  }

  private mapUrl(url: string | undefined, at: IImportSite): IMappedValue<string> {
    if (url === undefined || url === '') {
      const manual = this.itemBuilder.manual(
        at,
        'The request step has no url.',
        'Set the url by hand.',
      );
      return { value: null, items: [manual] };
    }
    return { value: url, items: [this.itemBuilder.exact(at, 'The url is kept.')] };
  }

  /** `fragment` and `skipped`: neither has a converted form, so each present one is reported. */
  private reportUnsupportedFields(step: IRunscopeStep, site: IImportSite): IImportItem[] {
    const items: IImportItem[] = [];
    if (step.fragment !== undefined && step.fragment !== '') {
      items.push(
        this.itemBuilder.manual(
          this.itemBuilder.child(site, 'fragment'),
          'The meaning of fragment is UNCONFIRMED (shape:step.fragment).',
          'Check what the fragment does in Runscope and recreate it by hand.',
        ),
      );
    }
    if (step.skipped === true) {
      items.push(
        this.itemBuilder.manual(
          this.itemBuilder.child(site, 'skipped'),
          'The meaning of skipped is UNCONFIRMED (shape:step.skipped); the step is converted and will run.',
          'Delete the step if Runscope did not run it.',
        ),
      );
    }
    return items;
  }

  /**
   * Each Runscope built-in template function call (`runscopeTemplateFunctionPattern`) in the URL, body, headers, query
   * or form: check-file templates have no functions, so the call is sent as written.
   */
  private reportTemplateFunctions(step: IRunscopeStep, site: IImportSite): IImportItem[] {
    const maps = { headers: step.headers, args: step.args, form: step.form };
    const texts = [
      { at: this.itemBuilder.child(site, 'url'), text: step.url ?? '' },
      { at: this.itemBuilder.child(site, 'body'), text: step.body ?? '' },
      ...Object.entries(maps).flatMap(([key, map]) =>
        Object.entries(map ?? {}).map(([name, values]) => ({
          at: this.itemBuilder.child(site, key, name),
          text: [values].flat().join(' '),
        })),
      ),
    ];
    return texts.flatMap(({ at, text }) =>
      [...text.matchAll(runscopeTemplateFunctionPattern)].map(([call]) =>
        this.itemBuilder.manual(
          at,
          `The template ${call} calls a Runscope built-in function; stainlex templates read only {{name}} and {{env.NAME}}, so it is sent as written and the step needs an edit.`,
          'Compute the value in a before script, set it with variables.set, and read it as {{name}}.',
        ),
      ),
    );
  }

  private mapNote(step: IRunscopeStep, site: IImportSite): IImportItem[] {
    if (step.note === undefined || step.note === '') {
      return [];
    }
    return [
      this.itemBuilder.exact(
        this.itemBuilder.child(site, 'note'),
        'The note is kept as the step note.',
      ),
    ];
  }

  private noteOf(step: IRunscopeStep): Pick<IMonitorStepConfig, 'note'> {
    return step.note === undefined || step.note === '' ? {} : { note: step.note };
  }

  private mapAssertions(
    step: IRunscopeStep,
    site: IImportSite,
  ): IMappedValue<IMonitorAssertionConfig[]> {
    const mapped = (step.assertions ?? []).map((assertion, index) =>
      this.assertionMapper.mapAssertion(
        assertion,
        this.itemBuilder.child(site, 'assertions', index),
      ),
    );
    return {
      value: mapped.flatMap((entry) => (entry.value === null ? [] : [entry.value])),
      items: mapped.flatMap((entry) => entry.items),
    };
  }

  private mapExtractions(
    step: IRunscopeStep,
    site: IImportSite,
  ): IMappedValue<IMonitorExtractionConfig[]> {
    const mapped = (step.variables ?? []).map((variable, index) =>
      this.extractionMapper.mapExtraction(
        variable,
        this.itemBuilder.child(site, 'variables', index),
      ),
    );
    return {
      value: mapped.flatMap((entry) => (entry.value === null ? [] : [entry.value])),
      items: mapped.flatMap((entry) => entry.items),
    };
  }
}

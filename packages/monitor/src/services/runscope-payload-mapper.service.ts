import type { JsonValue } from '@stainlex/config';

import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorRequestConfig } from '../interfaces/i-monitor-request-config.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { RunscopeAuthMapperService } from './runscope-auth-mapper.service.js';

/** The request body keys a step may set, at most one (appendix A.2). */
type RequestBody = Pick<IMonitorRequestConfig, 'json' | 'form' | 'multipart' | 'text'>;

/** Maps the headers, query and body of a Runscope request step (mapping page section 1). */
export class RunscopePayloadMapperService {
  /**
   * @param itemBuilder - builds the items.
   * @param authMapper - maps the step's `auth` to an `Authorization` header (mapping page section 7).
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly authMapper: RunscopeAuthMapperService,
  ) {}

  /**
   * Maps a request step's `headers` and `auth` to the request's headers and `basicAuth`. A header the step sets
   * itself wins over the one its auth builds.
   *
   * @param step - the Runscope step.
   * @param site - the step's site; the auth variable is named after its test and step.
   * @returns the headers and `basicAuth`, or `null` when the step sends neither.
   */
  mapStepHeaders(
    step: IRunscopeStep,
    site: IImportSite,
  ): IMappedValue<Pick<IMonitorRequestConfig, 'headers' | 'basicAuth'>> {
    const auth = this.authMapper.mapStepAuth(
      step.auth,
      this.itemBuilder.child(site, 'auth'),
      `${site.testName} step ${String(site.stepIndex)}`,
    );
    const headers = this.mapHeaders(step.headers, site);
    const items = [...headers.items, ...auth.items];
    if (auth.value === null && headers.value === null) {
      return { value: null, items };
    }
    const merged = { ...auth.value?.headers, ...headers.value };
    return {
      value: {
        ...(Object.keys(merged).length > 0 && { headers: merged }),
        ...(auth.value?.basicAuth !== undefined && { basicAuth: auth.value.basicAuth }),
      },
      items,
    };
  }

  /**
   * Maps `headers`. A header with several values is joined with `, `, as HTTP defines for repeated fields.
   *
   * @param headers - header name to values, or to one value written as a plain string.
   * @param site - the step's site.
   * @returns the headers, or `null` when the step has none.
   */
  mapHeaders(
    headers: Record<string, string | string[]> | undefined,
    site: IImportSite,
  ): IMappedValue<Record<string, string>> {
    const entries = Object.entries(headers ?? {}).map(([name, written]): [string, string[]] => [
      name,
      typeof written === 'string' ? [written] : written,
    ]);
    if (entries.length === 0) {
      return { value: null, items: [] };
    }
    const items: IImportItem[] = [];
    const mapped: Record<string, string> = {};
    for (const [name, values] of entries) {
      const at = this.itemBuilder.child(site, 'headers', name);
      if (values.length === 0) {
        items.push(
          this.itemBuilder.manual(
            at,
            `The header "${name}" has no value.`,
            'Set the header by hand.',
          ),
        );
        continue;
      }
      mapped[name] = values.join(', ');
      items.push(
        values.length === 1
          ? this.itemBuilder.exact(at, `The header "${name}" is kept.`)
          : this.itemBuilder.withChanges(
              at,
              `The ${values.length} values of header "${name}" are joined with ", ".`,
            ),
      );
    }
    return { value: mapped, items };
  }

  /**
   * Maps `args` to `query`. The meaning of `args` is UNCONFIRMED.
   *
   * @param args - argument name to values; `null` is read as absent.
   * @param site - the step's site.
   * @returns the query, or `null` when the step has none.
   */
  mapQuery(
    args: Record<string, string[]> | null | undefined,
    site: IImportSite,
  ): IMappedValue<Record<string, string>> {
    return this.mapSingleValued(args, site, 'args');
  }

  /**
   * Maps the request body. `body` wins over `form`, which wins over `multipart_form`; a lower one is `manual`
   * because the check file allows one body kind.
   *
   * @param step - the Runscope step.
   * @param site - the step's site.
   * @returns the body keys, or `null` when the step has no body.
   */
  mapBody(step: IRunscopeStep, site: IImportSite): IMappedValue<RequestBody> {
    const [first, ...rest] = this.collectBodies(step, site);
    if (first === undefined) {
      return { value: null, items: [] };
    }
    const extra = rest
      .flatMap((other) => other.items)
      .map((item) =>
        this.itemBuilder.manual(
          item,
          'The step has more than one body kind and a request takes one.',
          'Merge the bodies by hand.',
        ),
      );
    return { value: first.value, items: [...first.items, ...extra] };
  }

  private collectBodies(step: IRunscopeStep, site: IImportSite): Array<IMappedValue<RequestBody>> {
    const found: Array<IMappedValue<RequestBody>> = [];
    if (step.body !== undefined && step.body !== '') {
      found.push(this.mapRawBody(step, step.body, this.itemBuilder.child(site, 'body')));
    }
    if (Object.keys(step.form ?? {}).length > 0) {
      const form = this.mapSingleValued(step.form, site, 'form');
      found.push({ value: form.value === null ? null : { form: form.value }, items: form.items });
    }
    if ((step.multipart_form ?? []).length > 0) {
      found.push(this.mapMultipart(step, site));
    }
    return found;
  }

  /**
   * `request.json` re-serialises the parsed body and, when no `content-type` header is set, adds
   * `application/json`. The body is `exact` only when neither changes what is sent; otherwise `withChanges`.
   * Only the step's own headers are known here, so a type set by the environment alone is reported as added.
   */
  private mapRawBody(
    step: IRunscopeStep,
    body: string,
    at: IImportSite,
  ): IMappedValue<RequestBody> {
    try {
      const json = JSON.parse(body) as JsonValue;
      const changes = [
        ...(JSON.stringify(json) === body
          ? []
          : ['the body is re-serialised without its original spacing or number forms']),
        ...(this.hasContentType(step)
          ? []
          : ['a content-type of application/json is added unless the environment sets one']),
      ];
      const written = 'The body parses as JSON and is written as request.json';
      return {
        value: { json },
        items: [
          changes.length === 0
            ? this.itemBuilder.exact(at, `${written}; the bytes sent are the same.`)
            : this.itemBuilder.withChanges(at, `${written}; ${changes.join(', and ')}.`),
        ],
      };
    } catch {
      return {
        value: { text: body },
        items: [
          this.itemBuilder.exact(
            at,
            'The body is not JSON and is written as request.text; the check file has no body key.',
          ),
        ],
      };
    }
  }

  /** Whether the step's own headers name a content type, in any letter case. */
  private hasContentType(step: IRunscopeStep): boolean {
    return Object.keys(step.headers ?? {}).some((name) => name.toLowerCase() === 'content-type');
  }

  private mapMultipart(step: IRunscopeStep, site: IImportSite): IMappedValue<RequestBody> {
    const items: IImportItem[] = [];
    const parts: NonNullable<IMonitorRequestConfig['multipart']> = [];
    (step.multipart_form ?? []).forEach((part, index) => {
      const at = this.itemBuilder.child(site, 'multipart_form', index);
      if (part.name === undefined || part.value === undefined) {
        items.push(
          this.itemBuilder.manual(
            at,
            'A multipart part has no name or no value.',
            'Write the part by hand.',
          ),
        );
        return;
      }
      parts.push({ name: part.name, value: part.value });
      items.push(
        this.itemBuilder.withChanges(
          at,
          'The part is written as a text part; stainlex could not check how Runscope exports a file upload.',
        ),
      );
    });
    return { value: { multipart: parts }, items };
  }

  private mapSingleValued(
    map: Record<string, string[]> | null | undefined,
    site: IImportSite,
    key: string,
  ): IMappedValue<Record<string, string>> {
    const entries = Object.entries(map ?? {});
    if (entries.length === 0) {
      return { value: null, items: [] };
    }
    const mapped: Record<string, string> = {};
    const items: IImportItem[] = [];
    for (const [name, values] of entries) {
      const at = this.itemBuilder.child(site, key, name);
      const [only] = values;
      if (values.length === 1 && only !== undefined) {
        mapped[name] = only;
        items.push(
          this.itemBuilder.exact(
            at,
            `The ${key} entry "${name}" is kept as written; this shape was not yet seen in a real Runscope export.`,
            runscopeConfirmNameAction,
          ),
        );
      } else {
        items.push(
          this.itemBuilder.manual(
            at,
            `The ${key} entry "${name}" has ${values.length} values and the check file takes one.`,
            `Set the ${key} entry by hand.`,
          ),
        );
      }
    }
    return { value: mapped, items };
  }
}

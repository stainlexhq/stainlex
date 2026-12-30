import { YamlSourceService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createCheckFileLoader } from '../check-file-loader.wiring.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { InMemoryMonitorFileSource } from './in-memory.monitor-file-source.js';
import { SlackRunContextService } from './slack-run-context.service.js';

const checkText = `name: a
steps:
  - request: { method: GET, path: /owners }
`;

/** Loads `monitors/a.monitor.yml` and `monitors/sub/b.monitor.yml` from memory, so each has a `/` path. */
function loadChecks(directory: string): ILoadedCheck[] {
  const loader = createCheckFileLoader(
    new YamlSourceService(),
    new InMemoryMonitorFileSource([
      { path: `${directory}/a.monitor.yml`, text: checkText },
      { path: `${directory}/sub/b.monitor.yml`, text: checkText.replace('name: a', 'name: b') },
    ]),
    new AjvCompilingValidatorSource(),
  );
  return loader.load(directory).checks;
}

/** A run request whose only meaningful fields are the start directory, the root and the environment. */
function buildRequest(startDirectory: string, repositoryRoot: string): IMonitorRunRequest {
  return {
    checkDirectory: 'monitors',
    statePath: 'state.json',
    location: 'default',
    history: null,
    dashboard: null,
    includesDashboardExcerpts: true,
    names: [],
    isDueOnly: false,
    environmentName: null,
    label: null,
    concurrency: 4,
    runnerIntervalMs: null,
    isNotifying: false,
    repositoryRoot,
    runnerLabel: null,
    reportPath: null,
    overlapSkippedByName: new Map(),
    hostTimeLimitMs: null,
    environment: {},
    buildSource: {
      startDirectory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
  };
}

const redactionSet = { secrets: [] };
const service = new SlackRunContextService();

describe('SlackRunContextService', () => {
  it('makes edit paths relative to repositoryRoot without node:path', () => {
    const links = service.resolveLinks(
      buildRequest('/work/repo/api', '/work/repo'),
      loadChecks('monitors'),
      redactionSet,
    );
    expect([...links.editCheckPaths]).toEqual([
      ['monitors/a.monitor.yml', 'api/monitors/a.monitor.yml'],
      ['monitors/sub/b.monitor.yml', 'api/monitors/sub/b.monitor.yml'],
    ]);
  });

  it('reads absolute and backslash paths, and leaves out a check outside the root', () => {
    const request = buildRequest('C:\\work\\repo', 'C:/work/repo');
    const inside = service.resolveLinks(request, loadChecks('C:/work/repo/monitors'), redactionSet);
    expect([...inside.editCheckPaths.values()]).toEqual([
      'monitors/a.monitor.yml',
      'monitors/sub/b.monitor.yml',
    ]);
    const outside = service.resolveLinks(
      buildRequest('/work/repo', '/work/other'),
      loadChecks('monitors'),
      redactionSet,
    );
    expect(outside.editCheckPaths.size).toBe(0);
  });

  it('gives no link to a relative check path that climbs out of the root', () => {
    const links = service.resolveLinks(
      buildRequest('api', 'api'),
      loadChecks('../monitors'),
      redactionSet,
    );
    expect(links.editCheckPaths.size).toBe(0);
  });

  it('keeps a relative check path that folds back inside the root', () => {
    const links = service.resolveLinks(
      buildRequest('api', 'api'),
      loadChecks('x/../monitors'),
      redactionSet,
    );
    expect([...links.editCheckPaths.values()]).toEqual([
      'monitors/a.monitor.yml',
      'monitors/sub/b.monitor.yml',
    ]);
  });

  it('keeps the Slack card unchanged for location default', () => {
    const request = { ...buildRequest('api', 'api'), runnerLabel: 'AWS Lambda' };
    const links = service.resolveLinks(request, [], redactionSet);
    expect(links.runnerLabel).toBe('AWS Lambda');
  });

  it('names a location other than default after the runner', () => {
    const request = {
      ...buildRequest('api', 'api'),
      runnerLabel: 'AWS Lambda',
      location: 'eu-west',
    };
    const links = service.resolveLinks(request, [], redactionSet);
    expect(links.runnerLabel).toBe('AWS Lambda (eu-west)');
  });
});

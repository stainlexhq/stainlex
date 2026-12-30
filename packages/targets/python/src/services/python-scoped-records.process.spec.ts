import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** An API whose every path begins with a page, as the status page's own (F50). */
const scopedRecordsFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/scoped-records/', import.meta.url),
);

/**
 * What the check runs against the real build, through a mock transport: the header `Idempotency-Key`
 * is sent under its wire name only when given, a date below a body field is sent as its day, and the
 * dates of the answer are read, `null` included.
 */
const checkScript = [
  'import sys',
  'import json',
  'from datetime import date, datetime',
  'sys.path.insert(0, "src")',
  'import httpx',
  'from acme import Acme',
  'sent = []',
  'record = {"id": "c1", "created_at": "2026-06-01T10:00:00Z", "start_date": "2026-06-01", "holiday": {"name": "May Day", "date": "2026-05-01"}}',
  'def answer(request):',
  '    sent.append(request)',
  '    if request.url.path == "/v1/visits":',
  '        return httpx.Response(200, json={"id": "v1", "date": "2026-05-01", "datetime": "2026-05-01T10:00:00Z", "ended_at": "2026-05-02T10:00:00Z", "ended_on": "2026-05-02"})',
  '    if request.method == "DELETE":',
  '        return httpx.Response(204)',
  '    return httpx.Response(200, json=[record, {**record, "start_date": None}] if request.method == "GET" else record)',
  'client = Acme(api_key="t", http_client=httpx.Client(transport=httpx.MockTransport(answer)))',
  'made = client.components.create(page_id="p1", component={"name": "Search", "start_date": date(2026, 6, 1)}, idempotency_key="k1")',
  'assert sent[0].url.path == "/v1/pages/p1/components", sent[0].url',
  'assert sent[0].headers.get("Idempotency-Key") == "k1", sent[0].headers',
  'assert json.loads(sent[0].content) == {"component": {"name": "Search", "start_date": "2026-06-01"}}, sent[0].content',
  'assert made.start_date == date(2026, 6, 1) and not isinstance(made.start_date, datetime), made',
  'assert isinstance(made.created_at, datetime), made',
  'assert made.holiday is not None and made.holiday.date == date(2026, 5, 1), made',
  'client.components.delete("c1", page_id="p1")',
  'assert sent[1].url.path == "/v1/pages/p1/components/c1", sent[1].url',
  'assert "Idempotency-Key" not in sent[1].headers, sent[1].headers',
  'listed = client.components.list(page_id="p1")',
  'assert [entry.start_date for entry in listed] == [date(2026, 6, 1), None], listed',
  'visit = client.visits.retrieve(x_tags=["a", "b"])',
  'assert sent[3].headers.get("X-Tags") == "a,b", sent[3].headers',
  'assert visit.date == date(2026, 5, 1) and visit.ended_on == date(2026, 5, 2), visit',
  'assert isinstance(visit.datetime, datetime) and isinstance(visit.ended_at, datetime), visit',
  'print("scoped records ok")',
].join('\n');

describe('an API whose every path begins with a page, written with Python and run offline', () => {
  let root: string;
  let python: string;
  let byPath: ReadonlyMap<string, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const model = await buildFixtureModel(scopedRecordsFixtureDirectory, ['python']);
    const { pythonWriter } = createTestPythonModule();
    expect(pythonWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    byPath = new Map(files.map(({ path, content }) => [path, content]));
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-scoped-records-'));
    writeFiles(join(root, 'sdk'), files);
    python = await installPython(root, 2);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('names the argument of a hyphenated header in snake_case and sends it under its wire name (UNCONFIRMED, U-51)', () => {
    const components = byPath.get('src/acme/resources/components.py') ?? '';

    expect(components).toContain('        idempotency_key: str | Omit = omit,\n');
    expect(components).toContain('strip_not_given({"Idempotency-Key": idempotency_key})');
  });

  it('names the dates of a model through the datetime module, as one of its fields is named date (UNCONFIRMED; O types/schedule_for_stop_retrieve_params.py:5,15@b90fe1f)', () => {
    const component = byPath.get('src/acme/types/component.py') ?? '';

    expect(component).toContain('import datetime\n');
    expect(component).toContain('    created_at: datetime.datetime\n');
    expect(component).toContain('    start_date: Optional[datetime.date] = None\n');
    expect(component).toContain('    date: Optional[datetime.date] = None\n');
    expect(component).toContain('    extra: Optional[object] = None\n');
  });

  it('names them through the module under a name of its own when a field is named datetime (UNCONFIRMED)', () => {
    const visit = byPath.get('src/acme/types/visit.py') ?? '';

    expect(visit).toContain('import datetime as _datetime\n');
    expect(visit).toContain('    datetime: Optional[_datetime.datetime] = None\n');
    expect(visit).toContain('    ended_on: Optional[_datetime.date] = None\n');
  });

  it('sends the header only when given, sends and reads the dates, under Pydantic v2', async () => {
    const { stdout } = await execFileText(python, ['-I', '-c', checkScript], {
      cwd: join(root, 'sdk'),
    });

    expect(stdout).toContain('scoped records ok');
  });
});

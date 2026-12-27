import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createBarePython, installTimeoutMs, spawnCapture } from '../../test/python-process.js';
import { renderFieldDocstring } from '../constants/python-docstring.constant.js';

/** One hostile description and the `__doc__` Python must read from its docstring. */
interface IEscapeCase {
  /** The description. */
  description: string;
  /** The docstring's value, as `ast.get_docstring` cleans it. */
  value: string;
}

/**
 * The strings of the task 432 review (I1) and the simpler escapes: each must parse under warnings as
 * errors and read back as `value`. A kept escape reads as Python reads it (`\"` is `"`, `\\` is `\`).
 */
const escapeCases: readonly IEscapeCase[] = [
  { description: 'Holds """ inside.', value: 'Holds """ inside.' },
  { description: 'Four """" quotes.', value: 'Four """" quotes.' },
  { description: 'Five """"" quotes.', value: 'Five """"" quotes.' },
  { description: 'Escaped \\""" run.', value: 'Escaped """ run.' },
  {
    description: 'Ends with escaped backslash then quote \\\\"',
    value: 'Ends with escaped backslash then quote \\"',
  },
  { description: 'Bad name \\N{NOT A REAL NAME}', value: 'Bad name \\N{NOT A REAL NAME}' },
  { description: 'Open name \\N{BULLET', value: 'Open name \\N{BULLET' },
  { description: 'C:\\Users\\x1 \\d+', value: 'C:\\Users\\x1 \\d+' },
  { description: 'Ends in a backslash \\', value: 'Ends in a backslash \\' },
  { description: 'Ends in an escaped quote \\"', value: 'Ends in an escaped quote "' },
  { description: 'Ends in two quotes ""', value: 'Ends in two quotes ""' },
  { description: 'Ends in three quotes """', value: 'Ends in three quotes """' },
  { description: '"Starts" with a quote', value: '"Starts" with a quote' },
  { description: 'Holds a NUL\u0000 inside.', value: 'Holds a NUL\uFFFD inside.' },
  {
    description: 'Holds \u0001\u0008\u001b\u007f.',
    value: 'Holds \u0001\u0008\u001b\u007f.',
  },
];

/** Parses each module under warnings as errors and prints the docstrings that do not read back. */
const checkScript = [
  'import ast, json, sys, warnings',
  'warnings.simplefilter("error")',
  'failures = []',
  'with open(sys.argv[1], encoding="utf-8") as cases_file:',
  '    cases = json.load(cases_file)',
  'for case in cases:',
  '    try:',
  '        doc = ast.get_docstring(ast.parse(case["source"]).body[0])',
  '    except (SyntaxError, SyntaxWarning, DeprecationWarning) as error:',
  '        doc = "error: " + str(error)',
  '    if doc != case["value"]:',
  '        failures.append({"source": case["source"], "read": doc})',
  'print(json.dumps(failures))',
].join('\n');

/** A function whose docstring is the description's, at four spaces. */
function toSource(description: string): string {
  const lines = renderFieldDocstring(description).map((line) => (line === '' ? '' : `    ${line}`));
  return ['def documented():', ...lines, '    pass', ''].join('\n');
}

describe('model and params docstring escapes, parsed by the seeded CPython (task 432, review I1)', () => {
  let root = '';
  let python = '';

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-docstring-'));
    python = await createBarePython(root);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('each hostile string parses and reads back, on one line and as a paragraph of a longer docstring', async () => {
    const checks = escapeCases.flatMap(({ description, value }) => [
      { source: toSource(description), value },
      { source: toSource(`${description}\n\nMore.`), value: `${value}\n\nMore.` },
    ]);
    writeFileSync(join(root, 'cases.json'), JSON.stringify(checks));
    writeFileSync(join(root, 'check.py'), checkScript);

    const { status, stdout, stderr } = await spawnCapture(python, [
      '-I',
      join(root, 'check.py'),
      join(root, 'cases.json'),
    ]);

    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toEqual([]);
  });
});

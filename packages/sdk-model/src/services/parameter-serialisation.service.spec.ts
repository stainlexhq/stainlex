import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

/** The pointer of the first parameter of `get /items`. */
const firstParameterPointer = '/paths/~1items/get/parameters/0';

/** An array query parameter with no style. */
const arrayParameter = '{ name: ids, in: query, schema: { type: array, items: { type: string } } }';

/** The sentence a finding ends with when an array is sent. */
const arraySent = 'the array is sent comma separated (ids=a,b)';

/** The sentence a finding ends with when an object is sent. */
const objectSent = 'the object is sent as one bracketed key per member (x[key]=value)';

/**
 * Builds a spec with one `get /items` that takes the given parameters (YAML flow mappings) and a
 * config that binds it, with any extra top-level config lines.
 */
function buildItems(
  parameterLines: readonly string[],
  extraConfigLines: readonly string[] = [],
): Promise<IInlineBuild> {
  const specYaml = [
    'openapi: 3.1.0',
    'info: { title: Items API, version: 1.0.0 }',
    'paths:',
    '  /items:',
    '    get:',
    '      parameters:',
    ...parameterLines.map((line) => `        - ${line}`),
    "      responses: { '204': { description: ok } }",
  ].join('\n');
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    ...extraConfigLines,
    'resources:',
    '  items:',
    '    methods:',
    '      list: get /items',
    '',
  ].join('\n');
  return buildInlineSdkModel(specYaml, configYaml);
}

/** Lists each `Parameter/StyleNotHonoured` finding as severity, spec pointer and message. */
function listStyleFindings(build: IInlineBuild): Array<[string, string | undefined, string]> {
  return build.diagnostics
    .filter(({ code }) => code === 'Parameter/StyleNotHonoured')
    .map(({ severity, location, message }) => [severity, location.spec?.jsonPointer, message]);
}

describe('query style and explode (F19, D41)', () => {
  it('an array with no style raises nothing', async () => {
    const build = await buildItems([arrayParameter]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('deepObject with explode true on an object raises nothing', async () => {
    const build = await buildItems([
      '{ name: metadata, in: query, style: deepObject, explode: true, schema: { type: object, additionalProperties: { type: string } } }',
    ]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('form with explode false on an array raises nothing', async () => {
    const build = await buildItems([
      '{ name: ids, in: query, style: form, explode: false, schema: { type: array, items: { type: string } } }',
    ]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('form with explode true on an array raises Parameter/StyleNotHonoured at explode', async () => {
    const build = await buildItems([
      '{ name: ids, in: query, style: form, explode: true, schema: { type: array, items: { type: string } } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/explode`,
        `The query parameter 'ids' is written style: form, explode: true, which is not honoured: ${arraySent}.`,
      ],
    ]);
  });

  it('explode true on an array under comma offers query_settings.array_format: repeat, and under repeat raises nothing', async () => {
    const exploded =
      '{ name: tags, in: query, explode: true, schema: { type: array, items: { type: string } } }';

    const underComma = await buildItems([exploded]);
    const underRepeat = await buildItems([exploded], ['query_settings: { array_format: repeat }']);

    const fixes = underComma.diagnostics
      .filter(({ code }) => code === 'Parameter/StyleNotHonoured')
      .map(({ fix }) => fix);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toContain(
      'If you meant explode: true, set query_settings.array_format: repeat',
    );
    expect(listStyleFindings(underRepeat)).toEqual([]);
  });

  it('pipeDelimited raises Parameter/StyleNotHonoured at style', async () => {
    const build = await buildItems([
      '{ name: ids, in: query, style: pipeDelimited, schema: { type: array, items: { type: string } } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        `The query parameter 'ids' is written style: pipeDelimited, which is not honoured: ${arraySent}.`,
      ],
    ]);
  });

  it('deepObject on an array raises Parameter/StyleNotHonoured at style', async () => {
    const build = await buildItems([
      '{ name: ids, in: query, style: deepObject, explode: true, schema: { type: array, items: { type: string } } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        `The query parameter 'ids' is written style: deepObject, explode: true, which is not honoured: ${arraySent}.`,
      ],
    ]);
  });

  it('deepObject on a scalar raises Parameter/StyleNotHonoured at style', async () => {
    const build = await buildItems([
      '{ name: q, in: query, style: deepObject, explode: true, schema: { type: string } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        "The query parameter 'q' is written style: deepObject, explode: true, which is not honoured: the value is sent as a plain q=value pair.",
      ],
    ]);
  });

  it('allowReserved raises Parameter/StyleNotHonoured at allowReserved', async () => {
    const build = await buildItems([
      '{ name: q, in: query, allowReserved: true, schema: { type: string } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/allowReserved`,
        "The query parameter 'q' is written allowReserved: true, which is not honoured: reserved characters in its value are percent-encoded.",
      ],
    ]);
  });

  it('a header style other than simple raises Parameter/StyleNotHonoured; simple does not', async () => {
    const build = await buildItems([
      '{ name: x-trace, in: header, style: simple, schema: { type: string } }',
      '{ name: x-list, in: header, style: matrix, schema: { type: string } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        '/paths/~1items/get/parameters/1/style',
        "The header parameter 'x-list' is written style: matrix, which is not honoured: it is sent as style: simple, OpenAPI's default for a header parameter.",
      ],
    ]);
  });

  it('a path style other than simple raises Parameter/StyleNotHonoured', async () => {
    const build = await buildItems([
      '{ name: id, in: path, required: true, style: label, schema: { type: string } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        "The path parameter 'id' is written style: label, which is not honoured: it is sent as style: simple, OpenAPI's default for a path parameter.",
      ],
    ]);
  });

  it('a cookie style of form raises nothing and spaceDelimited does', async () => {
    const build = await buildItems([
      '{ name: a, in: cookie, style: form, schema: { type: string } }',
      '{ name: b, in: cookie, style: spaceDelimited, schema: { type: string } }',
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        '/paths/~1items/get/parameters/1/style',
        "The cookie parameter 'b' is written style: spaceDelimited, which is not honoured: it is sent as style: form, OpenAPI's default for a cookie parameter.",
      ],
    ]);
  });
});

describe('a query parameter typed by a union (F19)', () => {
  const objectUnion =
    'schema: { anyOf: [{ type: object, additionalProperties: { type: string } }, { type: object, properties: { a: { type: string } } }] }';
  const nullableObject =
    'schema: { anyOf: [{ type: object, additionalProperties: { type: string } }, { type: "null" }] }';
  const mixedUnion =
    'schema: { oneOf: [{ type: array, items: { type: string } }, { type: object, additionalProperties: { type: string } }] }';

  it('a union of objects with deepObject and explode true raises nothing', async () => {
    const build = await buildItems([
      `{ name: x, in: query, style: deepObject, explode: true, ${objectUnion} }`,
    ]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('a nullable object written as anyOf with deepObject and explode true raises nothing', async () => {
    const build = await buildItems([
      `{ name: x, in: query, style: deepObject, explode: true, ${nullableObject} }`,
    ]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('a union of objects with pipeDelimited raises a finding that says the object is bracketed', async () => {
    const build = await buildItems([
      `{ name: x, in: query, style: pipeDelimited, ${objectUnion} }`,
    ]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        `The query parameter 'x' is written style: pipeDelimited, which is not honoured: ${objectSent}.`,
      ],
    ]);
  });

  it('a union of an array and an object with no style raises nothing', async () => {
    const build = await buildItems([`{ name: x, in: query, ${mixedUnion} }`]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('a union of an array and an object with deepObject and explode true raises nothing', async () => {
    const build = await buildItems([
      `{ name: x, in: query, style: deepObject, explode: true, ${mixedUnion} }`,
    ]);

    expect(listStyleFindings(build)).toEqual([]);
  });

  it('a union of an array and an object with pipeDelimited raises a finding naming both', async () => {
    const build = await buildItems([`{ name: x, in: query, style: pipeDelimited, ${mixedUnion} }`]);

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        `The query parameter 'x' is written style: pipeDelimited, which is not honoured: the array is sent comma separated (x=a,b) or ${objectSent}.`,
      ],
    ]);
  });
});

describe('a query parameter serialised with content (F19)', () => {
  const contentParameter =
    '{ name: filter, in: query, content: { application/json: { schema: { type: object, additionalProperties: { type: string } } } } }';

  it('records the media type, which a style-serialised parameter has none of', async () => {
    const build = await buildItems([contentParameter, arrayParameter]);
    const method = build.model.resources[0]?.methods[0];

    expect(
      method?.parameters.map(({ wireName, contentMediaType }) => [wireName, contentMediaType]),
    ).toEqual([
      ['filter', 'application/json'],
      ['ids', null],
    ]);
  });

  it('raises no style finding, because content takes no style', async () => {
    const build = await buildItems([contentParameter]);

    expect(listStyleFindings(build)).toEqual([]);
  });
});

describe('query_settings (F19 contracts 1 and 2)', () => {
  /** The config lines that set both query formats. */
  const repeatAndDots = ['query_settings:', '  array_format: repeat', '  nested_format: dots'];

  it('query_settings {array_format: repeat, nested_format: dots} gives querySettings {repeat, dots}', async () => {
    const build = await buildItems([arrayParameter], repeatAndDots);

    expect(build.model.querySettings).toEqual({
      arrayFormat: 'repeat',
      nestedFormat: 'dots',
      targetDefaults: [],
    });
  });

  it('no query_settings gives {comma, brackets}', async () => {
    const build = await buildItems([arrayParameter]);

    expect(build.model.querySettings).toEqual({
      arrayFormat: 'comma',
      nestedFormat: 'brackets',
      targetDefaults: [],
    });
  });

  it('style form, explode true under repeat raises nothing; under comma raises Parameter/StyleNotHonoured', async () => {
    const exploded =
      '{ name: ids, in: query, style: form, explode: true, schema: { type: array, items: { type: string } } }';
    const underRepeat = await buildItems([exploded], ['query_settings: { array_format: repeat }']);
    const underComma = await buildItems([exploded], ['query_settings: { array_format: comma }']);

    expect(listStyleFindings(underRepeat)).toEqual([]);
    expect(listStyleFindings(underComma).map(([severity, pointer]) => [severity, pointer])).toEqual(
      [['warning', `${firstParameterPointer}/explode`]],
    );
  });

  it('style form, explode false under repeat raises Parameter/StyleNotHonoured naming the repeated pairs', async () => {
    const build = await buildItems(
      [
        '{ name: ids, in: query, style: form, explode: false, schema: { type: array, items: { type: string } } }',
      ],
      ['query_settings: { array_format: repeat }'],
    );

    expect(listStyleFindings(build)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/explode`,
        "The query parameter 'ids' is written style: form, explode: false, which is not honoured: the array is sent as one pair per item (ids=a&ids=b).",
      ],
    ]);
  });

  it('an explicit array style under indices or brackets raises Parameter/StyleNotHonoured at style, naming what is sent', async () => {
    const formWritten =
      '{ name: ids, in: query, style: form, explode: false, schema: { type: array, items: { type: string } } }';
    const underIndices = await buildItems(
      [formWritten],
      ['query_settings: { array_format: indices }'],
    );
    const underBrackets = await buildItems(
      [formWritten],
      ['query_settings: { array_format: brackets }'],
    );

    expect(listStyleFindings(underIndices)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        "The query parameter 'ids' is written style: form, explode: false, which is not honoured: the array is sent with an index in each key (ids[0]=a&ids[1]=b).",
      ],
    ]);
    expect(listStyleFindings(underBrackets).map(([, , message]) => message)).toEqual([
      "The query parameter 'ids' is written style: form, explode: false, which is not honoured: the array is sent with [] after each key (ids[]=a&ids[]=b).",
    ]);
  });

  it('deepObject under dots raises Parameter/StyleNotHonoured at style; no style raises nothing', async () => {
    const deepObject = await buildItems(
      [
        '{ name: x, in: query, style: deepObject, explode: true, schema: { type: object, additionalProperties: { type: string } } }',
      ],
      ['query_settings: { nested_format: dots }'],
    );
    const unstyled = await buildItems(
      ['{ name: x, in: query, schema: { type: object, additionalProperties: { type: string } } }'],
      ['query_settings: { nested_format: dots }'],
    );

    expect(listStyleFindings(deepObject)).toEqual([
      [
        'warning',
        `${firstParameterPointer}/style`,
        "The query parameter 'x' is written style: deepObject, explode: true, which is not honoured: the object is sent as one dotted key per member (x.key=value).",
      ],
    ]);
    expect(listStyleFindings(unstyled)).toEqual([]);
  });

  it('an explode with no style under dots raises Parameter/StyleNotHonoured at explode', async () => {
    const build = await buildItems(
      [
        '{ name: x, in: query, explode: true, schema: { type: object, additionalProperties: { type: string } } }',
      ],
      ['query_settings: { nested_format: dots }'],
    );

    expect(listStyleFindings(build).map(([, pointer]) => pointer)).toEqual([
      `${firstParameterPointer}/explode`,
    ]);
  });
});

describe('query_settings is honoured (F19, ruling R22 superseded)', () => {
  it('query_settings {array_format: repeat, nested_format: dots} gives querySettings {repeat, dots} and no Config/NotYetHonoured', async () => {
    const build = await buildItems(
      [arrayParameter],
      ['query_settings:', '  array_format: repeat', '  nested_format: dots'],
    );

    expect(build.model.querySettings).toEqual({
      arrayFormat: 'repeat',
      nestedFormat: 'dots',
      targetDefaults: [],
    });
    expect(build.diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured')).toEqual([]);
  });

  it('every array_format and nested_format value raises no Config/NotYetHonoured', async () => {
    for (const [arrayFormat, nestedFormat] of [
      ['comma', 'brackets'],
      ['indices', 'dots'],
      ['brackets', 'brackets'],
    ]) {
      const build = await buildItems(
        [arrayParameter],
        [`query_settings: { array_format: ${arrayFormat}, nested_format: ${nestedFormat} }`],
      );

      expect(
        build.diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured'),
        `${arrayFormat ?? ''} ${nestedFormat ?? ''}`,
      ).toEqual([]);
    }
  });
});

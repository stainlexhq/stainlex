import { ParameterLocation } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonHeaderArgument } from '../interfaces/i-python-header-argument.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import {
  rawResponsePropertyDocstring,
  renderMethodDocstring,
  renderWrapperPropertyDocstring,
  streamingResponsePropertyDocstring,
} from './python-method-docstring.constant.js';

/** The request options' fixed entries, as every `Args:` block ends (`O resources/agency.py:58-64@b90fe1f`). */
const requestOptionLines: readonly string[] = [
  '          extra_headers: Send extra headers',
  '',
  '          extra_query: Add additional query parameters to the request',
  '',
  '          extra_body: Add additional JSON properties to the request',
  '',
  '          timeout: Override the client-level default timeout for this request, in seconds',
];

/**
 * A method's parts with no argument beside the request options, and the given text.
 *
 * @param description - the method's text.
 * @returns the parts.
 */
function toParts(description: string | null): IResourceMethodParts {
  return {
    name: 'retrieve',
    description,
    isAsync: false,
    verb: '_get',
    pathArgumentNames: [],
    pathTemplateArguments: [],
    path: { text: '"/things"', imports: [] },
    keywordArguments: [],
    headerArguments: [],
    paramsModuleImport: null,
    paramsTypeName: null,
    response: { text: 'Thing', imports: [] },
    castTo: { text: 'Thing', imports: [] },
    bodyResponse: null,
    upload: null,
    securityArgument: null,
    hasIdempotencyKey: false,
    stream: null,
    isJsonLinesStream: false,
    page: null,
  };
}

/**
 * A keyword argument.
 *
 * @param name - its Python name.
 * @param description - its description.
 * @returns the argument.
 */
function toArgument(name: string, description: string | null): IPythonArgument {
  return {
    name,
    annotation: { text: 'str', imports: [] },
    isRequired: false,
    location: ParameterLocation.query,
    description,
  };
}

describe('renderMethodDocstring (task 432-M)', () => {
  it('writes no docstring for a method with no description and no summary', () => {
    expect(renderMethodDocstring(toParts(null), [])).toEqual([]);
    expect(renderMethodDocstring(toParts('  '), [])).toEqual([]);
  });

  it('writes a short text with no argument on one line (O resources/config.py:52@b90fe1f)', () => {
    expect(renderMethodDocstring(toParts('config'), [])).toEqual(['        """config"""']);
  });

  it('wraps a long text with no argument at 80 columns, the opening quotes alone and no Args (O resources/agencies_with_coverage.py:52-55@b90fe1f)', () => {
    const text =
      'Returns a list of all transit agencies currently supported by OneBusAway along with the center of their coverage area.';
    expect(renderMethodDocstring(toParts(text), [])).toEqual([
      '        """',
      '        Returns a list of all transit agencies currently supported by OneBusAway along',
      '        with the center of their coverage area.',
      '        """',
    ]);
  });

  it('writes Args with only the request options for a path argument (O resources/agency.py:54-65@b90fe1f)', () => {
    const parts = {
      ...toParts('Retrieve information for a specific transit agency identified by its ID.'),
      pathArgumentNames: ['agency_id'],
    };
    expect(renderMethodDocstring(parts, [])).toEqual([
      '        """',
      '        Retrieve information for a specific transit agency identified by its ID.',
      '',
      '        Args:',
      ...requestOptionLines,
      '        """',
    ]);
  });

  it('wraps an entry at 80 columns not counting its name, later paragraphs at the body indent, and leaves an undocumented argument out (I resources/embeddings.py:62-73@12b6674)', () => {
    const keywordArguments = [
      toArgument(
        'model',
        'The ID of the [model](https://docs.isaacus.com/models#embedding) to use for embedding.',
      ),
      toArgument('undocumented', null),
      toArgument(
        'texts',
        'The text or array of texts to embed.\n\nEach text must contain at least one non-whitespace character.',
      ),
    ];
    expect(
      renderMethodDocstring(
        toParts('Embed legal texts with an Isaacus legal AI embedder.'),
        keywordArguments,
      ),
    ).toEqual([
      '        """',
      '        Embed legal texts with an Isaacus legal AI embedder.',
      '',
      '        Args:',
      '          model: The ID of the [model](https://docs.isaacus.com/models#embedding) to use for',
      '              embedding.',
      '',
      '          texts: The text or array of texts to embed.',
      '',
      '              Each text must contain at least one non-whitespace character.',
      '',
      ...requestOptionLines,
      '        """',
    ]);
  });

  it("splits no summary off an entry (O resources/arrivals_and_departures_for_location.py, max_count, against its field's types/…_params.py:29-32@b90fe1f)", () => {
    const keywordArguments = [
      toArgument(
        'max_count',
        'The max size of the list of nearby stops and arrivals to return. Defaults to 250, max 1000.',
      ),
    ];
    expect(renderMethodDocstring(toParts('x'), keywordArguments).slice(3, 6)).toEqual([
      '        Args:',
      '          max_count: The max size of the list of nearby stops and arrivals to return. Defaults to',
      '              250, max 1000.',
    ]);
  });

  it('lists a header argument after the keyword ones (A resources/models.py:62-65@40155da)', () => {
    const header: IPythonHeaderArgument = {
      ...toArgument('betas', 'Optional header to specify the beta version(s) you want to use.'),
      wireName: 'anthropic-beta',
      isList: true,
    };
    const parts = { ...toParts('Get a specific model.'), headerArguments: [header] };
    expect(renderMethodDocstring(parts, [toArgument('limit', 'Number of items.')])).toEqual([
      '        """',
      '        Get a specific model.',
      '',
      '        Args:',
      '          limit: Number of items.',
      '',
      '          betas: Optional header to specify the beta version(s) you want to use.',
      '',
      ...requestOptionLines,
      '        """',
    ]);
  });

  it('wraps a first paragraph of two sentences, then cuts it after the first, which goes on the opening line (A resources/messages/batches.py:100-108@40155da)', () => {
    const text =
      'This endpoint is idempotent and can be used to poll for Message Batch completion. To access the results of a Message Batch, make a request to the `results_url` field in the response.\n\nLearn more about the Message Batches API in our [user guide](https://docs.claude.com/en/docs/build-with-claude/batch-processing)';
    const parts = { ...toParts(text), pathArgumentNames: ['message_batch_id'] };
    expect(renderMethodDocstring(parts, []).slice(0, 10)).toEqual([
      '        """This endpoint is idempotent and can be used to poll for Message Batch',
      '        completion.',
      '',
      '        To access the results of a Message Batch, make a request to the',
      '        `results_url` field in the response.',
      '',
      '        Learn more about the Message Batches API in our',
      '        [user guide](https://docs.claude.com/en/docs/build-with-claude/batch-processing)',
      '',
      '        Args:',
    ]);
  });

  it('keeps the rest of the cut line on its own line (A resources/messages/batches.py:143-146@40155da)', () => {
    const text =
      'List all Message Batches within a Workspace. Most recently created batches are returned first.';
    expect(renderMethodDocstring(toParts(text), [toArgument('limit', null)]).slice(0, 5)).toEqual([
      '        """List all Message Batches within a Workspace.',
      '',
      '        Most recently created batches are',
      '        returned first.',
      '',
    ]);
  });

  it('cuts two sentences of one wrapped line (P resources/images.py:66-68@5e36cd3)', () => {
    const text = 'Creates a variation of a given image. This endpoint only supports `dall-e-2`.';
    expect(renderMethodDocstring(toParts(text), [toArgument('n', null)]).slice(0, 4)).toEqual([
      '        """Creates a variation of a given image.',
      '',
      '        This endpoint only supports `dall-e-2`.',
      '',
    ]);
  });

  it('does not cut a sentence that ends at the end of a wrapped line (P resources/images.py:619-621@5e36cd3)', () => {
    const text =
      'Creates an image given a prompt. [Learn more](https://platform.openai.com/docs/guides/images).';
    expect(renderMethodDocstring(toParts(text), [toArgument('prompt', null)]).slice(0, 4)).toEqual([
      '        """',
      '        Creates an image given a prompt.',
      '        [Learn more](https://platform.openai.com/docs/guides/images).',
      '',
    ]);
  });

  it('escapes the text and the entries with the one-pass docstring escapes (UNCONFIRMED)', () => {
    expect(renderMethodDocstring(toParts('Matches \\d+ "quoted"'), [])).toEqual([
      '        """Matches \\\\d+ "quoted\\""""',
    ]);
    expect(
      renderMethodDocstring(toParts('Find.'), [toArgument('path', 'A path like C:\\data.')])[4],
    ).toBe('          path: A path like C:\\\\data.');
  });
});

describe('renderWrapperPropertyDocstring (task 432-M)', () => {
  it('links the raw-response anchor of the production repo (I resources/embeddings.py:30-35@12b6674)', () => {
    expect(
      renderWrapperPropertyDocstring(rawResponsePropertyDocstring, 'isaacus-dev/isaacus-python'),
    ).toEqual([
      '        """',
      '        This property can be used as a prefix for any HTTP method call to return',
      '        the raw response object instead of the parsed content.',
      '',
      '        For more information, see https://www.github.com/isaacus-dev/isaacus-python#accessing-raw-response-data-eg-headers',
      '        """',
    ]);
  });

  it('links the streaming anchor, without the branch (O resources/agency.py:36-40@b90fe1f)', () => {
    expect(
      renderWrapperPropertyDocstring(
        streamingResponsePropertyDocstring,
        'OneBusAway/python-sdk#main',
      ),
    ).toEqual([
      '        """',
      "        An alternative to `.with_raw_response` that doesn't eagerly read the response body.",
      '',
      '        For more information, see https://www.github.com/OneBusAway/python-sdk#with_streaming_response',
      '        """',
    ]);
  });

  it('writes no docstring without a production repo (UNCONFIRMED)', () => {
    expect(renderWrapperPropertyDocstring(rawResponsePropertyDocstring, undefined)).toEqual([]);
    expect(renderWrapperPropertyDocstring(rawResponsePropertyDocstring, null)).toEqual([]);
  });
});

import { todoContext } from '../constants/go-readme-example.constant.js';
import { GoReadmeBlock, type GoReadmeOptionBlock } from '../enums/go-readme-block.enum.js';
import type { IGoReadmeCallSource } from '../interfaces/i-go-readme-call-source.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { GoSourceService } from './go-source.service.js';
import type { GoTestCallService } from './go-test-call.service.js';

/**
 * Writes the README blocks whose calls end in request options: the client and per-request options,
 * the timeouts, the retries and the raw response (F34, F23). Each shape is the pinned README's (L,
 * lithic-go 0.116.0, K, knock-go 1.5.0), and is the same on both surfaces but for the call itself.
 */
export class GoReadmeOptionBlockService {
  /**
   * @param goTestCallService - names the client's constructor.
   * @param goSourceService - aligns the params struct's fields as gofmt does.
   */
  constructor(
    private readonly goTestCallService: GoTestCallService,
    private readonly goSourceService: GoSourceService,
  ) {}

  /**
   * Writes one of the option blocks.
   *
   * @param block - the block.
   * @param source - the example the block calls.
   * @param resultName - the variable the raw-response call assigns its result to.
   * @param context - the SDK.
   * @returns the block's lines, without the code fence.
   */
  renderBlock(
    block: GoReadmeOptionBlock,
    source: IGoReadmeCallSource,
    resultName: string,
    context: IGoSdkContext,
  ): string[] {
    const { call } = source;
    const writers: Readonly<Record<GoReadmeOptionBlock, () => string[]>> = {
      [GoReadmeBlock.requestOptions]: () => this.renderRequestOptions(call, context),
      [GoReadmeBlock.timeouts]: () => this.renderTimeouts(call),
      [GoReadmeBlock.retries]: () => this.renderRetries(call, context),
      [GoReadmeBlock.rawResponse]: () => this.renderRawResponse(call, resultName),
    };
    return writers[block]();
  }

  /** The client option and the per-request option (L README.md:152-164@0.116.0). */
  private renderRequestOptions(call: IGoTestCall, context: IGoSdkContext): string[] {
    return [
      `client := ${this.goTestCallService.toClientConstructor(context)}(`,
      '\t// Adds a header to every request made by the client',
      '\toption.WithHeader("X-Some-Header", "custom_header_info"),',
      ')',
      '',
      `${call.callee}(${todoContext}, ...,`,
      '\t// Override the header',
      '\toption.WithHeader("X-Some-Header", "some_other_custom_header_info"),',
      '\t// Add an undocumented field to the request body, using sjson syntax',
      '\toption.WithJSONSet("some.json.path", map[string]string{"my": "object"}),',
      ')',
    ];
  }

  /** The context timeout and the per-retry timeout (K README.md:233-243@4b86a0d). */
  private renderTimeouts(call: IGoTestCall): string[] {
    return [
      '// This sets the timeout for the request, including all the retries.',
      'ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)',
      'defer cancel()',
      ...this.renderCallWithOptions(call, '', 'ctx', [
        '// This sets the per-retry timeout',
        'option.WithRequestTimeout(20*time.Second),',
      ]),
    ];
  }

  /** The client's default and the per-request override (L README.md:272-286@0.116.0). */
  private renderRetries(call: IGoTestCall, context: IGoSdkContext): string[] {
    const { maxRetries } = context.model.client.retryPolicy;
    return [
      '// Configure the default for all requests:',
      `client := ${this.goTestCallService.toClientConstructor(context)}(`,
      `\toption.WithMaxRetries(0), // default is ${maxRetries}`,
      ')',
      '',
      '// Override per-request:',
      ...this.renderCallWithOptions(call, '', todoContext, ['option.WithMaxRetries(5),']),
    ];
  }

  /**
   * The call that reads the raw response, and the lines that print it (K README.md:286-300@4b86a0d).
   * H's block assigns the result to the `response` it has just declared as the `*http.Response`; the
   * result is named by the caller instead (UNCONFIRMED).
   */
  private renderRawResponse(call: IGoTestCall, resultName: string): string[] {
    return [
      '// Create a variable to store the HTTP response',
      'var response *http.Response',
      ...this.renderCallWithOptions(
        call,
        call.hasResult ? `${resultName}, err := ` : 'err := ',
        todoContext,
        ['option.WithResponseInto(&response),'],
      ),
      'if err != nil {',
      '\t// handle error',
      '}',
      ...(call.hasResult ? [`fmt.Printf("%+v\\n", ${resultName})`] : []),
      '',
      'fmt.Printf("Status Code: %d\\n", response.StatusCode)',
      'fmt.Printf("Headers: %+#v\\n", response.Header)',
    ];
  }

  /**
   * Lays out a call that ends in request options: on one line when it has only the context and
   * options with no comment (O README.md:237,248@f279718), else with each argument on its own line
   * (K README.md:237-243,273-277@4b86a0d).
   *
   * @param call - the call.
   * @param prefix - what it is assigned to, or `''`.
   * @param contextExpression - the context it takes.
   * @param optionLines - the options, each a line with its comma, comments between them.
   */
  private renderCallWithOptions(
    call: IGoTestCall,
    prefix: string,
    contextExpression: string,
    optionLines: readonly string[],
  ): string[] {
    const hasComment = optionLines.some((line) => line.startsWith('//'));
    const hasArguments = call.positionalArguments.length > 0 || call.fieldRows.length > 0;
    const head = `${prefix}${call.callee}(`;
    if (!hasArguments && !hasComment) {
      const params = call.paramsType === null ? [] : [`${call.paramsType}{}`];
      const options = optionLines.map((line) => line.replace(/,$/u, ''));
      return [`${head}${[contextExpression, ...params, ...options].join(', ')})`];
    }
    return [
      head,
      ...[contextExpression, ...call.positionalArguments].map((argument) => `\t${argument},`),
      ...this.renderParamsArgument(call),
      ...optionLines.map((line) => `\t${line}`),
      ')',
    ];
  }

  /** The params struct as its own argument lines, one tab in; none for a method without params. */
  private renderParamsArgument(call: IGoTestCall): string[] {
    if (call.paramsType === null) {
      return [];
    }
    return call.fieldRows.length === 0
      ? [`\t${call.paramsType}{},`]
      : [
          `\t${call.paramsType}{`,
          ...this.goSourceService.alignColumns(call.fieldRows, '\t\t'),
          '\t},',
        ];
  }
}

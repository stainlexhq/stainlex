import {
  findRootPackageName,
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
  mockServerBaseUrl,
  ParameterLocation,
  testBaseUrlVariable,
} from '@stainlex/sdk-model';
import {
  type IOutputFile,
  isStreamRead,
  type ITargetInspection,
  type ITestValueContext,
  type ITestValueOutcome,
  type IUnwritableShape,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { describeRuntimeSkip } from '../constants/mock-unserved-operation.constant.js';
import { findWrittenDiscriminator } from '../constants/streaming-method.constant.js';
import {
  findSpreadBodyUnion,
  findWholeBodyField,
  renderSpreadBodyEntries,
  toCallArguments,
} from '../constants/params-argument.constant.js';
import { isFileSent } from '../constants/upload-writing.constant.js';
import { renderEndpointTestFile } from '../constants/endpoint-test-file-layout.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { TypePosition } from '../enums/type-position.enum.js';
import type { IEndpointTestFileParts } from '../interfaces/i-endpoint-test-file-parts.js';
import type { IEndpointTestScope } from '../interfaces/i-endpoint-test-scope.js';
import { TypeScriptTestValueTypeReader } from './typescript.test-value-type-reader.js';

/**
 * The header parameters that frame the request body, in lower case. Their value must agree with the
 * body the runtime sends, which no derived value does: a `Content-Length` of `0` beside a body hangs
 * the request, and a `Content-Type` of `'Content-Type'` makes Prism answer 500 ("invalid media type").
 * So they have no valid derivation (D4), and an optional one is left out of the test (task 138).
 */
const bodyFramingHeaders: readonly string[] = ['content-type', 'content-length'];

/** The two tests every method gets, in order: the second sends every parameter, the first does not. */
const testVariants = [
  { title: 'only required params', includesOptional: false },
  { title: 'required and optional params', includesOptional: true },
];

/**
 * Builds an endpoint test file (`tests/api-resources/<resource path>.test.ts`, or `top-level.test.ts`
 * for the client's own methods): for every method, one test that calls it with only its required
 * parameters and one that calls it with all of them, against the mock server (F35).
 *
 * @remarks
 * The SDK model carries types, not the spec's examples, so `TestValueService` derives every value
 * from the type alone.
 *
 * The client is imported by the package's name, from the SDK model's `targetPackages`, as a user
 * imports it (G47-I3); the SDK's tsconfig and Jest config map that name to `src/index`.
 */
export class EndpointTestFileService {
  /**
   * @param parts - the naming, test value, type position and skip services the tests are written
   *   with.
   */
  constructor(private readonly parts: IEndpointTestFileParts) {}

  /**
   * Builds one endpoint test file. It imports the client class, and `toFile` beside it when a
   * tested method sends a file, which its tests upload through `toFile` (F15).
   *
   * @param scope - the file's path, the methods it tests and what they are called on.
   * @param model - the SDK model, for the client's options and the models the parameters name.
   * @returns the file, unformatted and without the generated-file header.
   * @throws UnwritableSdkModelException when the SDK model names no TypeScript package, which the
   *   unwritable-shape finder lists first.
   */
  buildTestFile(scope: IEndpointTestScope, model: ISdkModel): IOutputFile {
    const { className } = model.client;
    const baseContext: ITestValueContext = {
      includesOptional: false,
      model,
      typeReader: this.readRequestTypes(model),
      isCoerced: false,
      modelsInProgress: [],
      findings: null,
    };
    const tests = scope.methods.flatMap((method) =>
      testVariants.map((variant) => this.buildTest(scope.receiver, method, variant, baseContext)),
    );
    const packageName = findRootPackageName(model, typescriptTarget);
    if (packageName === undefined) {
      throw new UnwritableSdkModelException(
        typescriptTarget,
        scope.path,
        'no package name to import',
      );
    }
    return {
      path: scope.path,
      content: renderEndpointTestFile({
        packageName,
        className,
        isToFileImported: isFileSent(scope.methods),
        optionLines: this.buildClientOptionLines(model),
        title: scope.title,
        tests: tests.join('\n\n'),
        treeShakableResource: scope.treeShakableResource,
      }),
    };
  }

  /**
   * Inspects a method's tests by running the render that writes them over both test variants, so
   * the refusal, the omission and the written value come from one traversal. Nothing is written.
   *
   * @param ownerPath - the dotted resource path the method is on, or `client`.
   * @param method - the method.
   * @param model - the SDK model.
   * @returns the shapes the render recorded, in parameter order, possibly repeated; and the
   *   `Test/ValueOmitted` Warnings (T11, D4), one per optional entry or parameter left out of the
   *   test with optional params and one per value that skips a test, possibly repeated across the
   *   two tests; `UnwritableShapeFinderService.inspect` keeps each once. Nothing for a method whose
   *   tests the config skips, because no value of theirs is derived (F35).
   */
  inspectTests(ownerPath: string, method: IMethodModel, model: ISdkModel): ITargetInspection {
    const shapes: IUnwritableShape[] = [];
    if (this.parts.endpointTestSkipService.resolveConfiguredReason(method, model) !== null) {
      return { shapes, warnings: [] };
    }
    const { testValueFindingService } = this.parts;
    const warnings = this.buildFindingArguments(ownerPath, method, model, shapes).flatMap(
      ({ leftOut, blocking }) => [
        ...leftOut.map(({ wireName, cause }) =>
          testValueFindingService.toOmissionWarning(
            cause,
            `${wireName} is left out of the test with optional params`,
          ),
        ),
        ...blocking.map((cause) =>
          testValueFindingService.toOmissionWarning(cause, 'the test is skipped'),
        ),
      ],
    );
    return { shapes, warnings };
  }

  /** Builds both test variants' arguments with findings collected into `shapes`. */
  private buildFindingArguments(
    ownerPath: string,
    method: IMethodModel,
    model: ISdkModel,
    shapes: IUnwritableShape[],
  ): Array<ITestValueOutcome<string[]>> {
    return testVariants.map(({ includesOptional }) =>
      this.buildArguments(method, {
        includesOptional,
        model,
        typeReader: this.readRequestTypes(model),
        isCoerced: false,
        modelsInProgress: [],
        findings: {
          shapes,
          subject: `method ${ownerPath}.${method.name}`,
          specPointer: method.specPointer,
        },
      }),
    );
  }

  /**
   * Writes the options of the client every test shares: the required options, the
   * `required_in_tests` options and the credential options of the test alternative
   * (`IClientModel.testCredentialOptionNames`, P12-c) with placeholder values, pointed at the mock
   * server unless `TEST_API_BASE_URL` names another. Which security alternative Stainless fills in
   * its own tests, and the rule for choosing it, are UNCONFIRMED (D38).
   */
  private buildClientOptionLines(model: ISdkModel): string[] {
    const options = model.client.options
      .filter(({ isSetInTestClient }) => isSetInTestClient)
      .map(
        (option) =>
          `${this.parts.typeScriptNamingService.toCamelCase(option.name, model.casing)}: ${this.parts.testValueService.renderOptionValue(option, model)},`,
      );
    return [
      ...options,
      `baseURL: process.env['${testBaseUrlVariable}'] ?? '${mockServerBaseUrl}',`,
    ];
  }

  /**
   * Writes one test: it calls the method and, when the method has a JSON response, checks that one
   * came back. A test the config skips (`skip_test_reason`, `disable_mock_tests`) is written as
   * skipped with that reason and no body, before any value is derived (F35, M2c task 121). A test
   * that a value with no valid derivation blocks is written as skipped, with the reason in a comment
   * above it and no body (T11, D4; the form is UNCONFIRMED against Stainless's `skip_test_reason`
   * output).
   */
  private buildTest(
    receiver: string,
    method: IMethodModel,
    variant: (typeof testVariants)[number],
    baseContext: ITestValueContext,
  ): string {
    const methodName = this.parts.typeScriptNamingService.toCamelCase(
      method.name,
      baseContext.model.casing,
    );
    const title = `${methodName}: ${variant.title}`;
    const { endpointTestSkipService } = this.parts;
    const configuredReason = endpointTestSkipService.resolveConfiguredReason(
      method,
      baseContext.model,
    );
    if (configuredReason !== null) {
      return endpointTestSkipService.writeSkippedTest(title, configuredReason, null);
    }
    const { result, blocking } = this.buildArguments(method, {
      ...baseContext,
      includesOptional: variant.includesOptional,
    });
    const call = `${receiver}.${methodName}(${result.join(', ')})`;
    const isAlwaysPresent =
      method.responseType !== null &&
      (method.responseEnvelopeProperty === null || method.isResponseEnvelopePropertyRequired);
    const body = isAlwaysPresent
      ? [`const response = await ${call};`, 'expect(response).toBeDefined();']
      : [`await ${call};`];
    const [cause] = blocking;
    if (cause === undefined) {
      return [`test('${title}', async () => {`, ...body, '});'].join('\n');
    }
    const isCallKept = blocking.length === 1 && isStreamRead(method);
    return endpointTestSkipService.writeSkippedTest(
      title,
      endpointTestSkipService.describeBlockingValue(cause),
      isCallKept ? body : null,
    );
  }

  /**
   * Builds the call's arguments: every positional parameter, then the params object when it has any
   * field to send. A params object with no required or soft-required field is left out of the first
   * test, as a caller would leave it out. Its body fields are the ones the body's object keywords
   * allow (`TestValueDeriverService.selectParamsFields`, T4). An optional params field whose value has no
   * valid derivation is left out; any other such value blocks the test (T11, D4). An operation no
   * test can pass against a mock blocks it alone, and no value is derived
   * (`TestValueFindingService.findOperationSkip`, with the TypeScript runtime's own reasons: a
   * multipart part it renames, a required form body it sends empty), except a stream's: its call is
   * still written in the skipped test, so the SDK's compile checks it.
   */
  private buildArguments(
    method: IMethodModel,
    context: ITestValueContext,
  ): ITestValueOutcome<string[]> {
    const { testValueFindingService } = this.parts;
    const runtimeReason = describeRuntimeSkip(method, context);
    const skip = testValueFindingService.findOperationSkip(method, context, runtimeReason);
    if (skip === null) {
      return this.buildCallArguments(method, context);
    }
    if (!isStreamRead(method)) {
      return { result: [], leftOut: [], blocking: [skip] };
    }
    const call = this.buildCallArguments(method, context);
    return { ...call, blocking: [skip, ...call.blocking] };
  }

  /**
   * Derives the call's arguments, as `buildArguments` describes. A dual-mode stream's first test
   * passes `{}` (`toArguments`), which its non-streaming overload takes, and its discriminator is
   * sent `false`, the non-streaming overload (UNCONFIRMED against Stainless's tests).
   */
  private buildCallArguments(
    method: IMethodModel,
    context: ITestValueContext,
  ): ITestValueOutcome<string[]> {
    const discriminator = findWrittenDiscriminator(method);
    const outcome: ITestValueOutcome<string[]> = { result: [], leftOut: [], blocking: [] };
    const positional = method.parameters
      .filter(isPositionalArgument)
      .flatMap((parameter) => this.renderParameter(parameter, false, context, outcome) ?? []);
    const paramsFields = method.parameters.filter(isParamsField);
    const bodySelection = this.parts.testValueDeriverService.selectParamsFields(
      paramsFields.filter(({ location }) => location === ParameterLocation.body),
      method.paramsObjectConstraints,
      context,
    );
    const fields = paramsFields.flatMap((parameter) => {
      if (parameter.location === ParameterLocation.body) {
        return bodySelection.result.filter(({ wireName }) => wireName === parameter.wireName);
      }
      return context.includesOptional || isParameterRequiredInSignature(parameter)
        ? [parameter]
        : [];
    });
    const composed = this.parts.testValueService.renderComposedEntries(
      method.paramsComposedModels,
      fields.map(({ name }) => name),
      context,
    );
    outcome.leftOut.push(...composed.leftOut);
    outcome.blocking.push(...bodySelection.blocking, ...composed.blocking);
    const spreadBody =
      findSpreadBodyUnion(method) === null ? undefined : findWholeBodyField(method);
    const fieldEntries = fields.flatMap((parameter) => {
      const isOmittable = !isParameterRequiredInSignature(parameter);
      const text =
        parameter === discriminator
          ? 'false'
          : this.renderParameter(parameter, isOmittable, context, outcome);
      if (text === null) {
        return [];
      }
      const key = this.parts.typeScriptNamingService.toPropertyKey(parameter.name);
      return parameter === spreadBody ? renderSpreadBodyEntries(text) : [`${key}: ${text}`];
    });
    return {
      ...outcome,
      result: toCallArguments(method, positional, [...composed.result, ...fieldEntries]),
    };
  }

  /**
   * Writes a parameter's value, adding what was left out of it to `outcome`. When a value with no
   * valid derivation blocks it, an omittable parameter is itself left out, and any other blocks the
   * test.
   *
   * @returns the value as TypeScript, `{}` for a type with no finite value, or `null` when the
   *   parameter is left out or blocks the test.
   */
  private renderParameter(
    parameter: IParameterModel,
    isOmittable: boolean,
    context: ITestValueContext,
    outcome: ITestValueOutcome<string[]>,
  ): string | null {
    const { result, leftOut, blocking } = this.renderParameterValue(parameter, context);
    outcome.leftOut.push(...leftOut);
    const [cause] = blocking;
    if (cause === undefined) {
      return result ?? '{}';
    }
    if (isOmittable) {
      outcome.leftOut.push({ wireName: parameter.wireName, cause });
    } else {
      outcome.blocking.push(...blocking);
    }
    return null;
  }

  /**
   * Writes a parameter's value, named after the parameter's SDK name. Any parameter but a body field
   * reaches the mock as text, which it coerces before validating (`isCoerced`, D3 I2). A query
   * parameter's value that lists objects, which the runtime cannot encode, has no valid derivation
   * (`TestValueService.renderQueryValue`, T15), and neither has a header framing the body
   * (`bodyFramingHeaders`).
   */
  private renderParameterValue(
    parameter: IParameterModel,
    context: ITestValueContext,
  ): ITestValueOutcome<string | null> {
    const { findings } = context;
    const coercedContext: ITestValueContext = {
      ...context,
      isCoerced: parameter.location !== ParameterLocation.body,
    };
    const parameterContext: ITestValueContext =
      findings === null
        ? coercedContext
        : {
            ...coercedContext,
            findings: {
              ...findings,
              subject: `parameter ${parameter.wireName} of ${findings.subject}`,
              specPointer: parameter.specPointer,
            },
          };
    if (
      parameter.location === ParameterLocation.header &&
      bodyFramingHeaders.includes(parameter.wireName.toLowerCase())
    ) {
      const reason = 'a header framing the request body, which must agree with the body sent';
      const cause = this.parts.testValueFindingService.toOmittedValue(
        parameter.wireName,
        reason,
        parameterContext,
      );
      return { result: null, leftOut: [], blocking: [cause] };
    }
    const { type, name, example } = parameter;
    return parameter.location === ParameterLocation.query
      ? this.parts.testValueService.renderQueryValue(type, name, parameterContext, example)
      : this.parts.testValueService.renderPrunedValue(type, name, parameterContext, example);
  }

  /**
   * Builds the reader of a request's types, for the deriver: the position a test's values are
   * written in, where a model with a params model is filled from it (`TypeScriptTestValueTypeReader`).
   */
  private readRequestTypes(model: ISdkModel): TypeScriptTestValueTypeReader {
    const { typePositionService, composedTypeService } = this.parts;
    const typeScope = typePositionService.buildScope(TypePosition.request, model.models);
    return new TypeScriptTestValueTypeReader(typePositionService, composedTypeService, typeScope);
  }
}

import { type ISdkModel, type ModelNamingService } from '@stainlex/sdk-model';
import { toGoStringLiteral } from '@stainlex/target-go/naming';
import { type IOutputFile, type TestValue, TestValueKind } from '@stainlex/writer-kit';

import { listClientFlags } from '../constants/cli-client-flag.constant.js';
import { maxItemsFlagName } from '../constants/cli-flag-name.constant.js';
import { toJsonObject, toJsonText } from '../constants/cli-flag-use.constant.js';
import { toImportLines } from '../constants/cli-go-source.constant.js';
import { toModuleImports } from '../constants/cli-resource-source.constant.js';
import { toFlagArguments } from '../constants/cli-test-argument.constant.js';
import { CliBodyKind } from '../enums/cli-body-kind.enum.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
import type { ICliCommandSource } from '../interfaces/i-cli-command-source.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import type { ICliTestValues } from '../interfaces/i-cli-test-values.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import type { CliResourceFileService } from './cli-resource-file.service.js';
import type { CliTestValueService } from './cli-test-value.service.js';

/** The line breaks of a reason, and the blanks beside them, which are joined onto one line. */
const lineBreakPattern = /\s*[\r\n]+\s*/g;

/** How many items a test of a paginated command reads: a mock can answer every page with a next one. */
const testedItemCount = 10;

/**
 * Writes `pkg/cmd/<resource>_test.go`: one test per command, run against the F35 mock server (F30, M10 task
 * 809; appendix A.35).
 *
 * @remarks
 * - `regular flags` gives every parameter through its flag; `inner flags` gives an object's fields through
 *   theirs, after `requestflag.CheckInnerFlags`; `piping data` pipes the body and gives the rest as flags,
 *   which a file cannot be, so only a JSON body has it.
 * - The global flags come first, the credential one leading, so no parameter's flag hides them (R46).
 * - No test is skipped for the mock's sake (U-4). One whose request needs a value the spec allows none for says
 *   so with `t.Skip`, as the Go SDK's test of the method does. So does one whose method has a
 *   `skip_test_reason`, for that reason, which wins.
 * - The runtime's `internal/mocktest` (task 802) must supply `Run(t, args...)`,
 *   `RunWithInput(t, input, args...)` and `File(t)`, which writes a file and returns its path.
 */
export class CliTestFileService {
  /**
   * @param cliResourceFileService - lists the files the commands are in.
   * @param cliTestValueService - derives the values the tests send.
   * @param modelNamingService - spells a credential's test value.
   */
  constructor(
    private readonly cliResourceFileService: CliResourceFileService,
    private readonly cliTestValueService: CliTestValueService,
    private readonly modelNamingService: ModelNamingService,
  ) {}

  /**
   * Writes every resource's tests.
   *
   * @param context - what the CLI is written from.
   * @returns one file beside each resource file, in the same order.
   */
  buildFiles(context: ICliWriteContext): IOutputFile[] {
    const { mocktest, requestflag } = toModuleImports(context.identity);
    return this.cliResourceFileService.listFileSources(context).map(({ fileStem, sources }) => {
      const tests = sources.map((source) => {
        const testValues = this.deriveTestValues(source, context.model);
        return { source, testValues, isRun: testValues.blockingReason === null };
      });
      const runTests = tests.filter(({ isRun }) => isRun);
      const hasInnerFlags = runTests.some(({ source }) => this.hasInnerFlags(source.flags));
      // Go refuses an import nothing uses, so a file whose every test is skipped has no module of its own.
      const moduleImports = [
        ...(runTests.length > 0 ? [mocktest] : []),
        ...(hasInnerFlags ? [requestflag] : []),
      ];
      const lines = [
        'package cmd',
        '',
        'import (',
        '\t"testing"',
        ...(moduleImports.length > 0 ? ['', ...toImportLines(moduleImports)] : []),
        ')',
        ...tests.flatMap(({ source, testValues }) => [
          '',
          ...this.renderTest(source, testValues, context.model),
        ]),
      ];
      return {
        path: `pkg/cmd/${fileStem}_test.go`,
        content: `${context.header}${lines.join('\n')}\n`,
      };
    });
  }

  /** The values of a command's test, or why it is skipped: its method's `skip_test_reason` first. */
  private deriveTestValues({ flags, leaf }: ICliCommandSource, model: ISdkModel): ICliTestValues {
    const { cliSkipTestReason } = leaf.method;
    return cliSkipTestReason === null
      ? this.cliTestValueService.deriveValues(leaf.method, flags, model)
      : {
          values: new Map(),
          blockingReason: cliSkipTestReason.trim().replaceAll(lineBreakPattern, ' '),
        };
  }

  /** One command's test. */
  private renderTest(
    source: ICliCommandSource,
    testValues: ICliTestValues,
    model: ISdkModel,
  ): string[] {
    const { goVariable } = source.leaf;
    return [
      `func Test${goVariable.charAt(0).toUpperCase()}${goVariable.slice(1)}(t *testing.T) {`,
      ...(testValues.blockingReason === null
        ? this.renderSubtests(source, testValues, this.listCommandArguments(source, model))
        : [`\tt.Skip(${toGoStringLiteral(`skipped: ${testValues.blockingReason}`)})`]),
      '}',
    ];
  }

  /** The subtests of a command whose request can be sent. */
  private renderSubtests(
    source: ICliCommandSource,
    { values }: ICliTestValues,
    commandArguments: readonly string[],
  ): string[] {
    const { flags, leaf } = source;
    const entries = [...values];
    const bodyEntries = entries.filter(([flag]) => this.isInBody(flag));
    const otherArguments = this.toArguments(entries.filter(([flag]) => !this.isInBody(flag)));
    return [
      ...this.renderSubtest(
        'regular flags',
        this.renderCall('Run', [...commandArguments, ...this.toArguments(entries)]),
      ),
      ...(this.hasInnerFlags(flags)
        ? this.renderSubtest('inner flags', [
            `if err := requestflag.CheckInnerFlags(${leaf.goVariable}); err != nil {`,
            '\tt.Fatal(err)',
            '}',
            ...this.renderCall('Run', [
              ...commandArguments,
              ...entries.flatMap(([flag, value]) => this.toInnerArguments(flag, value)),
            ]),
          ])
        : []),
      ...(leaf.bodyKind === CliBodyKind.applicationJson && bodyEntries.length > 0
        ? this.renderSubtest(
            'piping data',
            this.renderCall('RunWithInput', [
              toGoStringLiteral(this.toPipedBody(bodyEntries)),
              ...commandArguments,
              ...otherArguments,
            ]),
          )
        : []),
    ];
  }

  /** A call of the mock test helper, with a line per flag. */
  private renderCall(functionName: string, lines: readonly string[]): string[] {
    return [`mocktest.${functionName}(`, '\tt,', ...lines.map((line) => `\t${line},`), ')'];
  }

  /** One subtest. */
  private renderSubtest(name: string, lines: readonly string[]): string[] {
    return [
      `\tt.Run(${toGoStringLiteral(name)}, func(t *testing.T) {`,
      ...lines.map((line) => `\t\t${line}`),
      '\t})',
    ];
  }

  /** The credentials, then the command's words, then the cap on a paginated one, a line each. */
  private listCommandArguments(
    { leaf, typedCommand }: ICliCommandSource,
    model: ISdkModel,
  ): string[] {
    const toLine = (words: readonly string[]): string => words.map(toGoStringLiteral).join(', ');
    return [
      ...listClientFlags(model)
        .filter(({ option }) => option.securitySchemeName !== null)
        .map(({ flagName, option }) =>
          toLine([
            `--${flagName}`,
            `My ${this.modelNamingService.toCapitalWords(option.name, model.casing)}`,
          ]),
        ),
      toLine(typedCommand.split(' ')),
      ...(leaf.handlerKind === CliHandlerKind.paginated
        ? [toLine([`--${maxItemsFlagName}`, String(testedItemCount)])]
        : []),
    ];
  }

  /** Every flag's arguments. */
  private toArguments(entries: ReadonlyArray<[ICliFlag, TestValue]>): string[] {
    return entries.flatMap(([flag, value]) => toFlagArguments(flag, value));
  }

  /** A flag's arguments, an object's or its list's first object's fields through their inner flags. */
  private toInnerArguments(flag: ICliFlag, value: TestValue): string[] {
    const object = value.kind === TestValueKind.list ? value.items[0] : value;
    if (flag.innerFlags.length === 0 || object?.kind !== TestValueKind.object) {
      return toFlagArguments(flag, value);
    }
    return flag.innerFlags.flatMap((innerFlag) => {
      const entry = object.entries.find(({ wireName }) => wireName === innerFlag.wireName);
      return entry === undefined ? [] : toFlagArguments(innerFlag, entry.value);
    });
  }

  /** The body as piped data: the whole body flag's value, or an object of the body fields. */
  private toPipedBody(entries: ReadonlyArray<[ICliFlag, TestValue]>): string {
    const root = entries.find(([{ location }]) => location === CliFlagLocation.bodyRoot);
    return root === undefined
      ? toJsonObject(entries.map(([{ wireName }, value]) => [wireName, value]))
      : toJsonText(root[1]);
  }

  /** Whether a flag's value is in the body. */
  private isInBody({ location }: ICliFlag): boolean {
    return location === CliFlagLocation.body || location === CliFlagLocation.bodyRoot;
  }

  /** Whether any flag has inner flags. */
  private hasInnerFlags(flags: readonly ICliFlag[]): boolean {
    return flags.some(({ innerFlags }) => innerFlags.length > 0);
  }
}

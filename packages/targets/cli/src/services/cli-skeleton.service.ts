import {
  HttpMethod,
  type IClientOptionModel,
  type IMethodModel,
  type IParameterModel,
  type IResourceModel,
  type ISdkModel,
  ParameterLocation,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type GoNamingService,
  type IGoNamingContext,
  GoSurface,
  type ModulePathService,
  resolveGoClientName,
  type SurfaceSelectionService,
} from '@stainlex/target-go/naming';
import { CliBodyInput, type ICliCommandMap, type IOutputFile } from '@stainlex/writer-kit';

import type { ICliSkeletonCommand } from '../interfaces/i-cli-skeleton-command.js';

/**
 * The walking skeleton's only command (M8 task 728): one plain `GET` method of the SDK as one CLI
 * command, written as a small Go program over the Go SDK, plus the command map the conformance
 * driver reads.
 *
 * @remarks
 * Task 806's command renderer replaces this whole service: it is thin on purpose, holds no rule 806
 * keeps, and nothing else in the package reads it but the writer and the driver.
 * - The command is `<resource path...> <method>` with one `--<path-parameter>` flag each, the global
 *   `--base-url`, `--format json`, and one flag per string client option (`--api-key`); it prints the
 *   response's raw JSON.
 * - The module path is `github.com/<repository slug>` when the CLI has one, else its binary name:
 *   the real module identity is another task's.
 */
export class CliSkeletonService {
  /**
   * @param goNamingService - names the Go SDK's services, methods and option functions.
   * @param surfaceSelectionService - picks the Go surface the SDK is written on.
   * @param modulePathService - resolves the Go SDK's module path and `go` version.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly surfaceSelectionService: SurfaceSelectionService,
    private readonly modulePathService: ModulePathService,
  ) {}

  /**
   * Finds the method the skeleton runs: the first, resources in model order and their sub-resources
   * after their methods, that is a `GET` with only positional string path parameters, no pagination
   * or streaming, a model response, and neither it nor its resource excluded from the CLI or Go.
   *
   * @param model - the SDK model.
   * @returns the command, or `null` when no method qualifies.
   */
  findCommand(model: ISdkModel): ICliSkeletonCommand | null {
    return this.findInResources(model.resources, []);
  }

  /**
   * Writes the CLI's files: `go.mod` and `main.go`.
   *
   * @param model - the SDK model.
   * @returns the files, none when the model has no `targets.cli` or no qualifying method.
   * @throws UnwritableSdkModelException when `targets.go` lacks its module identity.
   */
  buildFiles(model: ISdkModel): readonly IOutputFile[] {
    const command = this.findCommand(model);
    if (command === null || model.cliTarget === null) {
      return [];
    }
    return [
      { path: 'go.mod', content: this.buildGoMod(model, null) },
      { path: 'main.go', content: this.buildMain(model, command) },
    ];
  }

  /**
   * Writes the CLI's `go.mod`.
   *
   * @param model - the SDK model.
   * @param goSdkDirectory - the folder the Go SDK sits in beside the CLI, replacing the module; `null`
   *   for the customer's own file, which holds no local path.
   * @returns the file's content.
   */
  buildGoMod(model: ISdkModel, goSdkDirectory: string | null): string {
    const { modulePath, goVersion } = this.modulePathService.requireModuleIdentity(model.goTarget);
    return [
      `module ${this.resolveModulePath(model)}`,
      '',
      `go ${goVersion}`,
      '',
      `require ${modulePath} v0.0.0`,
      ...(goSdkDirectory === null ? [] : ['', `replace ${modulePath} => ../${goSdkDirectory}`]),
      '',
    ].join('\n');
  }

  /**
   * Writes the command map the conformance driver reads.
   *
   * @param model - the SDK model.
   * @returns the map; no command when the model has no qualifying method.
   */
  buildCommandMap(model: ISdkModel): ICliCommandMap {
    const command = this.findCommand(model);
    return {
      binaryName: model.cliTarget?.binaryName ?? '',
      commands:
        command === null
          ? []
          : [
              {
                target: [...command.resourcePath, command.method.name].join('.'),
                commandPath: this.toCommandWords(command),
                flags: command.pathParameters.map(({ wireName }) => ({
                  argument: wireName,
                  flag: this.toFlagName(wireName),
                })),
                bodyInput: CliBodyInput.flags,
              },
            ],
    };
  }

  /**
   * Names the flag a snake_case name is passed as, `--` and its kebab-case.
   *
   * @param name - a wire or option name.
   */
  toFlagName(name: string): string {
    return `--${name.replaceAll('_', '-')}`;
  }

  /** The words after the binary that select the command. */
  private toCommandWords(command: ICliSkeletonCommand): string[] {
    return [...command.resourcePath, command.method.name].map((word) => word.replaceAll('_', '-'));
  }

  /** The CLI module's path: `github.com/<slug>`, else the binary name. */
  private resolveModulePath(model: ISdkModel): string {
    const slug = model.cliTarget?.repositorySlug ?? null;
    return slug === null ? (model.cliTarget?.binaryName ?? 'cli') : `github.com/${slug}`;
  }

  /** The first qualifying method of the resources, each resource's methods before its sub-resources. */
  private findInResources(
    resources: readonly IResourceModel[],
    parentPath: readonly string[],
  ): ICliSkeletonCommand | null {
    for (const resource of resources) {
      const resourcePath = [...parentPath, resource.name];
      if (resource.excludedTargets.some((target) => ['cli', 'go'].includes(target))) {
        continue;
      }
      const found =
        this.findInMethods(resource.methods, resourcePath) ??
        this.findInResources(resource.subresources, resourcePath);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  /** The first qualifying method of one resource's methods. */
  private findInMethods(
    methods: readonly IMethodModel[],
    resourcePath: readonly string[],
  ): ICliSkeletonCommand | null {
    for (const method of methods) {
      if (this.isSkeletonMethod(method)) {
        return { resourcePath, method, pathParameters: method.parameters };
      }
    }
    return null;
  }

  /** Whether the skeleton can call the method: see {@link findCommand}. */
  private isSkeletonMethod(method: IMethodModel): boolean {
    return (
      method.httpMethod === HttpMethod.get &&
      method.pagination === null &&
      method.streaming === null &&
      method.responseType?.kind === TypeReferenceKind.model &&
      !method.excludedTargets.some((target) => ['cli', 'go'].includes(target)) &&
      method.parameters.every((parameter) => this.isPositionalStringPath(parameter))
    );
  }

  /** Whether a parameter is a positional path parameter the CLI can take as a string flag. */
  private isPositionalStringPath(parameter: IParameterModel): boolean {
    return (
      parameter.location === ParameterLocation.path &&
      parameter.isPositional &&
      parameter.type.kind === TypeReferenceKind.primitive &&
      parameter.type.primitive === PrimitiveKind.string
    );
  }

  /**
   * Writes `main.go`: one command over the Go SDK, built on the surface the SDK is written on.
   *
   * @param model - the SDK model.
   * @param command - the command to write.
   * @returns the file's content, gofmt-canonical and LF only (P3).
   */
  private buildMain(model: ISdkModel, command: ICliSkeletonCommand): string {
    const { modulePath } = this.modulePathService.requireModuleIdentity(model.goTarget);
    const namingContext = this.surfaceSelectionService.resolveNamingContext(model);
    const words = this.toCommandWords(command);
    const stringOptions = model.client.options.filter(({ type }) => type === PrimitiveKind.string);
    const usage =
      `${words.join(' ')} ${command.pathParameters.map(({ wireName }) => `${this.toFlagName(wireName)} <value>`).join(' ')}`.trim();
    return [
      ...this.buildHeader(model.cliTarget?.binaryName ?? 'cli', modulePath),
      'func run(args []string) error {',
      `\tif len(args) < ${words.length} || ${words.map((word, index) => `args[${index}] != "${word}"`).join(' || ')} {`,
      `\t\treturn fmt.Errorf("usage: ${usage}")`,
      '\t}',
      `\tflags := flag.NewFlagSet("${words.join(' ')}", flag.ContinueOnError)`,
      '\tbaseURL := flags.String("base-url", "", "The API base URL.")',
      '\tformat := flags.String("format", "json", "The output format; only json is written.")',
      ...stringOptions.map(
        (option, index) =>
          `\toption${index} := flags.String("${this.toFlagName(option.name).slice(2)}", "", "The ${option.name} client option.")`,
      ),
      ...command.pathParameters.map(
        ({ wireName }, index) =>
          `\targument${index} := flags.String("${this.toFlagName(wireName).slice(2)}", "", "The ${wireName} path parameter.")`,
      ),
      `\tif err := flags.Parse(args[${words.length}:]); err != nil {`,
      '\t\treturn err',
      '\t}',
      '\tif *format != "json" {',
      '\t\treturn fmt.Errorf("unsupported format %q", *format)',
      '\t}',
      '\topts := []option.RequestOption{}',
      '\tif *baseURL != "" {',
      '\t\topts = append(opts, option.WithBaseURL(*baseURL))',
      '\t}',
      ...stringOptions.flatMap((option, index) =>
        this.buildOptionLines(option, index, namingContext),
      ),
      `\tclient := sdk.New${resolveGoClientName(model.goTarget)}(opts...)`,
      `\tres, err := client.${this.buildCall(command, namingContext)}`,
      '\tif err != nil {',
      '\t\treturn err',
      '\t}',
      `\tfmt.Println(res${namingContext.surface === GoSurface.v1 ? '.JSON.RawJSON()' : '.RawJSON()'})`,
      '\treturn nil',
      '}',
      '',
    ].join('\n');
  }

  /**
   * The top of `main.go`: its comment, imports and `main`, which only call `run`.
   *
   * @param binaryName - the CLI's binary name.
   * @param modulePath - the Go SDK's module path.
   * @returns the lines.
   */
  private buildHeader(binaryName: string, modulePath: string): string[] {
    return [
      `// Command ${binaryName} is the walking skeleton of the generated CLI (M8 task 728):`,
      '// one command over the Go SDK.',
      'package main',
      '',
      'import (',
      '\t"context"',
      '\t"flag"',
      '\t"fmt"',
      '\t"os"',
      '',
      `\tsdk "${modulePath}"`,
      `\t"${modulePath}/option"`,
      ')',
      '',
      'func main() {',
      '\tif err := run(os.Args[1:]); err != nil {',
      '\t\tfmt.Fprintln(os.Stderr, "Error:", err)',
      '\t\tos.Exit(1)',
      '\t}',
      '}',
      '',
    ];
  }

  /** `if *optionN != "" { opts = append(opts, option.With<Option>(*optionN)) }`. */
  private buildOptionLines(
    option: IClientOptionModel,
    index: number,
    namingContext: IGoNamingContext,
  ): string[] {
    return [
      `\tif *option${index} != "" {`,
      `\t\topts = append(opts, option.${this.goNamingService.toOptionFunctionName(option, namingContext)}(*option${index}))`,
      '\t}',
    ];
  }

  /** The SDK call, `<Service>.<Method>(context.Background(), *argumentN...)`. */
  private buildCall(command: ICliSkeletonCommand, namingContext: IGoNamingContext): string {
    const service = command.resourcePath
      .map((name) => this.goNamingService.toExportedName(name, namingContext))
      .join('.');
    const method = this.goNamingService.toMethodName(command.method.name, namingContext);
    const argumentList = command.pathParameters.map((_parameter, index) => `*argument${index}`);
    return `${service}.${method}(${['context.Background()', ...argumentList].join(', ')})`;
  }
}

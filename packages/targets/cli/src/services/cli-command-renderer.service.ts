import {
  HttpMethod,
  type IMethodModel,
  type ISdkModel,
  jsonMediaType,
  toMediaTypeEssence,
} from '@stainlex/sdk-model';
import { toGoStringLiteral } from '@stainlex/target-go/naming';

import { listGlobalFlagNames } from '../constants/cli-client-flag.constant.js';
import { maxItemsFlagName, outputFlagNames } from '../constants/cli-flag-name.constant.js';
import { toMarkedUsage } from '../constants/cli-deprecation.constant.js';
import { toHelpText } from '../constants/cli-help-text.constant.js';
import { alignFields } from '../constants/cli-go-source.constant.js';
import {
  libraryImports,
  toHandlerName,
  toModuleImports,
} from '../constants/cli-resource-source.constant.js';
import { CliBodyKind } from '../enums/cli-body-kind.enum.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
import type { ICliCommandLeaf } from '../interfaces/i-cli-command-leaf.js';
import type { ICliCommandSource } from '../interfaces/i-cli-command-source.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import type { ICliGoDeclaration } from '../interfaces/i-cli-go-declaration.js';
import type { ICliInnerFlag } from '../interfaces/i-cli-inner-flag.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import { CliFlagTypeService } from './cli-flag-type.service.js';

/** The field of `requestflag.Flag` that says where a value is sent, but for a body sent whole. */
const locationFields: ReadonlyMap<CliFlagLocation, string> = new Map([
  [CliFlagLocation.path, 'PathParam'],
  [CliFlagLocation.query, 'QueryPath'],
  [CliFlagLocation.header, 'HeaderPath'],
  [CliFlagLocation.body, 'BodyPath'],
]);

/** The flags a command has beside its parameters, by its handler (`listOwnFlagNames`). */
const ownFlagLines: ReadonlyMap<CliHandlerKind, readonly string[]> = new Map([
  [
    CliHandlerKind.paginated,
    [
      '&cli.Int64Flag{',
      `\tName:        "${maxItemsFlagName}",`,
      '\tUsage:       "The most items to print (default: all of them)",',
      '\tHideDefault: true,',
      '},',
    ],
  ],
  [
    CliHandlerKind.binaryResponse,
    [
      '&cli.StringFlag{',
      `\tName:      "${outputFlagNames.long}",`,
      `\tAliases:   []string{"${outputFlagNames.short}"},`,
      '\tUsage:     "The file to write the response to (default: standard output)",',
      '\tTakesFile: true,',
      '},',
    ],
  ],
]);

/** Indents lines by one tab. */
const indent = (lines: readonly string[]): string[] => lines.map((line) => `\t${line}`);

/**
 * Writes the `cli.Command` variable of each command, with its flags (F30, M10 task 806; design §3.1 and
 * §3.3, appendix A.9).
 */
export class CliCommandRenderer {
  /**
   * @param cliFlagTypeService - says whether a body allows extra fields; stateless, so one of its own by
   *   default.
   */
  constructor(private readonly cliFlagTypeService: CliFlagTypeService = new CliFlagTypeService()) {}

  /**
   * Writes one command's variable.
   *
   * @param source - the command.
   * @param context - what the CLI is written from.
   * @returns the declaration.
   */
  renderCommand(source: ICliCommandSource, context: ICliWriteContext): ICliGoDeclaration {
    const { flags, leaf, typedCommand } = source;
    const { goVariable } = leaf;
    const { binaryName } = context.identity;
    const outerFlags = flags.filter(({ innerFlags }) => innerFlags.length > 0);
    const [head, tail] =
      outerFlags.length === 0
        ? ['cli.Command{', ['}']]
        : [
            'requestflag.WithInnerFlags(cli.Command{',
            [
              '}, map[string][]requestflag.HasOuterFlag{',
              ...indent(outerFlags.flatMap((flag) => this.renderInnerFlags(flag))),
              '})',
            ],
          ];
    return {
      lines: [
        `// ${goVariable} is the command ${binaryName} ${typedCommand}.`,
        `var ${goVariable} = ${head}`,
        ...indent([...this.renderFields(source, context), ...this.renderFlags(source)]),
        ...tail,
      ],
      imports: [
        libraryImports.cli,
        ...(flags.length === 0 ? [] : [toModuleImports(context.identity).requestflag]),
      ],
    };
  }

  /** The command's one-line fields. */
  private renderFields(
    { flags, leaf, typedCommand }: ICliCommandSource,
    { identity, model }: ICliWriteContext,
  ): string[] {
    const { deprecation, description, httpMethod, path, summary } = leaf.method;
    const usage = toHelpText(
      toMarkedUsage(
        description ?? summary ?? `Sends ${httpMethod.toUpperCase()} ${path}`,
        deprecation,
      ),
    ).trim();
    const notes = [
      ...this.describeStream(leaf),
      ...this.describeHiddenFlags(flags, `${identity.binaryName} <flag> ${typedCommand}`, model),
    ];
    return alignFields([
      `Name: ${toGoStringLiteral(leaf.name)},`,
      `Usage: ${toGoStringLiteral(usage)},`,
      ...(notes.length === 0
        ? []
        : [`Description: ${toGoStringLiteral(toHelpText(notes.join('\n\n')))},`]),
      'Suggest: true,',
      'HideHelpCommand: true,',
      `Action: ${toHandlerName(leaf.goVariable)},`,
      ...this.listMetadataFields(leaf, model),
    ]);
  }

  /**
   * What the runtime reads of the spec beside the flags.
   *
   * - The media type of a JSON body, when it is not `application/json`.
   * - What a body field with no flag is: refused, or taken with no note. When the spec says neither, the
   *   runtime sends the field and names it in a note (ruling R52).
   * - Whether the request changes nothing. Only then may the command run without piped data when standard input
   *   is open but silent.
   */
  private listMetadataFields({ bodyKind, method }: ICliCommandLeaf, model: ISdkModel): string[] {
    const mediaType = method.requestMediaType ?? jsonMediaType;
    const isOtherJson =
      bodyKind === CliBodyKind.applicationJson && toMediaTypeEssence(mediaType) !== jsonMediaType;
    const onlyReads = [HttpMethod.get, HttpMethod.head].includes(method.httpMethod);
    const entries = [
      ...(onlyReads ? ['"onlyReads": true'] : []),
      ...(isOtherJson ? [`"bodyMediaType": ${toGoStringLiteral(mediaType)}`] : []),
      ...this.listExtraFieldEntries(method, model),
    ];
    return entries.length === 0 ? [] : [`Metadata: map[string]any{${entries.join(', ')}},`];
  }

  /** Whether a method's body refuses or allows fields with no flag; none when the spec says neither. */
  private listExtraFieldEntries(method: IMethodModel, model: ISdkModel): string[] {
    if (this.cliFlagTypeService.refusesExtraFields(method, model)) {
      return ['"refusesExtraFields": true'];
    }
    return this.cliFlagTypeService.allowsExtraFields(method, model)
      ? ['"allowsExtraFields": true']
      : [];
  }

  /**
   * Says where a global flag goes when a parameter of the command has its name, which hides it after the
   * command (ruling R46).
   *
   * @param flags - the command's flags.
   * @param usage - the command line with the global flag in its place.
   * @param model - the SDK model, whose client options are global flags.
   * @returns the text; none when no parameter hides a global flag.
   */
  private describeHiddenFlags(
    flags: readonly ICliFlag[],
    usage: string,
    model: ISdkModel,
  ): string[] {
    const globalNames = listGlobalFlagNames(model);
    const hiddenNames = flags
      .filter(({ name }) => globalNames.includes(name))
      .map(({ name }) => `--${name}`);
    return hiddenNames.length === 0
      ? []
      : [
          `After this command, ${hiddenNames.join(', ')} sets a parameter of the request. To set the global flag of that name, put it before the resource: ${usage}`,
        ];
  }

  /** Says how a streaming command prints, and that it always streams when a body field could choose. */
  private describeStream({ handlerKind, method }: ICliCommandLeaf): string[] {
    if (handlerKind !== CliHandlerKind.streaming) {
      return [];
    }
    const text = 'Prints each event on a line of its own, as it arrives.';
    const streamField = method.streaming?.paramDiscriminator ?? null;
    return [
      streamField === null
        ? text
        : `${text} This command always streams, so it has no flag for the body field ${streamField}.`,
    ];
  }

  /** The command's flags: its parameters', then its own. */
  private renderFlags({ flags, leaf }: ICliCommandSource): string[] {
    const flagLines = [
      ...flags.flatMap((flag) => this.renderFlag(flag)),
      ...(ownFlagLines.get(leaf.handlerKind) ?? []),
    ];
    return flagLines.length === 0 ? [] : ['Flags: []cli.Flag{', ...indent(flagLines), '},'];
  }

  /** One request flag. */
  private renderFlag(flag: ICliFlag): string[] {
    const {
      allowedValues,
      dataAliases,
      goType,
      isFileInput,
      isNullableList,
      isRequired,
      location,
      wireName,
    } = flag;
    const locationField = locationFields.get(location);
    return [
      `&requestflag.Flag[${goType}]{`,
      ...indent(
        alignFields([
          `Name: ${toGoStringLiteral(flag.name)},`,
          `Usage: ${toGoStringLiteral(flag.usage)},`,
          ...(isRequired ? ['Required: true,'] : []),
          ...this.listConstantFields(flag),
          locationField === undefined
            ? 'BodyRoot: true,'
            : `${locationField}: ${toGoStringLiteral(wireName)},`,
          ...(isFileInput ? ['FileInput: true,'] : []),
          ...(isNullableList ? ['Nullable: true,'] : []),
          ...this.listTextsField('DataAliases', dataAliases),
          ...this.listTextsField('AllowedValues', allowedValues),
        ]),
      ),
      '},',
    ];
  }

  /** The flags of one outer flag's fields, under its name. */
  private renderInnerFlags({ innerFlags, name }: ICliFlag): string[] {
    return [
      `${toGoStringLiteral(name)}: {`,
      ...indent(innerFlags.flatMap((innerFlag) => this.renderInnerFlag(innerFlag))),
      '},',
    ];
  }

  /** One inner flag. */
  private renderInnerFlag({
    allowedValues,
    dataAliases,
    goType,
    isNullableList,
    isRequired,
    name,
    usage,
    wireName,
  }: ICliInnerFlag): string[] {
    return [
      `&requestflag.InnerFlag[${goType}]{`,
      ...indent(
        alignFields([
          `Name: ${toGoStringLiteral(name)},`,
          `Usage: ${toGoStringLiteral(usage)},`,
          `InnerField: ${toGoStringLiteral(wireName)},`,
          ...(isRequired ? ['Required: true,'] : []),
          ...(isNullableList ? ['Nullable: true,'] : []),
          ...this.listTextsField('DataAliases', dataAliases),
          ...this.listTextsField('AllowedValues', allowedValues),
        ]),
      ),
      '},',
    ];
  }

  /** The fields that make a flag always send a constant. */
  private listConstantFields({
    constantValue: value,
    goType,
  }: Pick<ICliFlag, 'constantValue' | 'goType'>): string[] {
    if (value === null) {
      return [];
    }
    // A number that is no integer is held as its text.
    const isText = typeof value === 'string' || !['bool', 'int64'].includes(goType);
    const literal = isText ? toGoStringLiteral(String(value)) : String(value);
    const shownValue = toHelpText(String(value));
    return [
      `Default: ${literal},`,
      ...(shownValue === String(value) ? [] : [`DefaultText: ${toGoStringLiteral(shownValue)},`]),
      'Const: true,',
    ];
  }

  /** A field that holds a list of texts, when there are any. */
  private listTextsField(name: string, texts: readonly string[]): string[] {
    return texts.length === 0
      ? []
      : [`${name}: []string{${texts.map(toGoStringLiteral).join(', ')}},`];
  }
}

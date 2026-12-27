import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';
import {
  type ISnippetParts,
  type ISnippetValueSource,
  type ITargetWarning,
  type SnippetField,
  type TestValue,
  TestValueKind,
  testValueOmittedCode,
} from '@stainlex/writer-kit';
import type { SurfaceSelectionService } from '@stainlex/target-go/naming';

import { toTypedCommand } from '../constants/cli-command-name.constant.js';
import { toFlagUses } from '../constants/cli-flag-use.constant.js';
import { toShellWord } from '../constants/cli-shell-word.constant.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import type { ICliFlagUse } from '../interfaces/i-cli-flag-use.js';
import type { CliCommandTreeService } from './cli-command-tree.service.js';
import type { CliFlagMapper } from './cli-flag-mapper.service.js';
import type { CliFlagTypeService } from './cli-flag-type.service.js';

/** The path a snippet gives a file parameter. */
const filePlaceholder = 'path/to/file';

/** Why a required value a README example leaves out stops a snippet, worded to follow `is`. */
const exampleGapReason = 'a required value the README example does not give';

/**
 * Writes a method's snippet as a command line: `<binary> <resource> <method> --flag value` (F30, F36, M10
 * task 811).
 *
 * @remarks
 * - The flags are the command's own (`CliFlagMapper`), with the names and the types the CLI has.
 * - A README example gives the values it holds, and every required value it lacks is a finding. Without one,
 *   each required parameter is sent with a derived value, and so is a body sent whole.
 * - An object is one flag with its JSON, a list one use of its flag per item, and a file a path. So a required
 *   value is always written or reported, never left out in silence.
 */
export class CliSnippetService {
  /**
   * @param cliCommandTreeService - says how the command is run, which reserves some flag names.
   * @param cliFlagMapper - maps the method's parameters to flags.
   * @param cliFlagTypeService - lists the fields of the models a body composes.
   * @param surfaceSelectionService - selects the Go surface the CLI calls.
   */
  constructor(
    private readonly cliCommandTreeService: CliCommandTreeService,
    private readonly cliFlagMapper: CliFlagMapper,
    private readonly cliFlagTypeService: CliFlagTypeService,
    private readonly surfaceSelectionService: SurfaceSelectionService,
  ) {}

  /**
   * Writes the command line.
   *
   * @param binaryName - the CLI's binary.
   * @param parts - the method and where its values come from.
   * @returns the command line, or a finding per required value it cannot give.
   */
  renderSnippet(
    binaryName: string,
    { located, model, valueSource }: Pick<ISnippetParts, 'located' | 'model' | 'valueSource'>,
  ): string | ITargetWarning[] {
    const { method, resourcePath } = located;
    const surface = this.surfaceSelectionService.selectSurface(model.goTarget);
    const handlerKind = this.cliCommandTreeService.selectHandlerKind(method, surface);
    const typedCommand = toTypedCommand(resourcePath, method.name);
    const words = [toShellWord(binaryName), typedCommand];
    const warnings: ITargetWarning[] = [];
    for (const flag of this.cliFlagMapper.mapFlags({ handlerKind, method }, model)) {
      const value = this.findValue(flag, method, model, valueSource);
      if (value?.kind === TestValueKind.omitted) {
        warnings.push(
          this.toWarning(
            `${value.name} is ${value.reason}`,
            typedCommand,
            method,
            value.specPointer,
          ),
        );
      } else if (value !== null) {
        words.push(...toFlagUses(flag, value).map((use) => this.toShellText(use)));
      } else if (flag.isRequired && flag.constantValue === null) {
        warnings.push(
          this.toWarning(`${flag.wireName} is ${exampleGapReason}`, typedCommand, method, null),
        );
      }
    }
    return warnings.length === 0 ? words.join(' ') : warnings;
  }

  /** A flag's value; `null` for one the snippet leaves out: a constant, or one that need not be sent. */
  private findValue(
    flag: ICliFlag,
    method: IMethodModel,
    model: ISdkModel,
    valueSource: ISnippetValueSource,
  ): TestValue | null {
    const field = this.findField(flag, method, model);
    if (flag.constantValue !== null || field === undefined || !valueSource.isSet(field)) {
      return null;
    }
    // A command with no body shows nothing of a method that is all body.
    const isShown =
      flag.isRequired || flag.location === CliFlagLocation.bodyRoot || valueSource.includesOptional;
    return isShown ? valueSource.resolveValue(field) : null;
  }

  /** What a flag was mapped from: the method's parameter, or the field of a model its body composes. */
  private findField(
    { location, wireName }: ICliFlag,
    { paramsComposedModels, parameters }: IMethodModel,
    model: ISdkModel,
  ): SnippetField | undefined {
    const fieldLocation = location === CliFlagLocation.bodyRoot ? CliFlagLocation.body : location;
    const isField = (candidate: Pick<IParameterModel, 'location' | 'wireName'>): boolean =>
      candidate.wireName === wireName && String(candidate.location) === String(fieldLocation);
    return (
      parameters.find(isField) ??
      paramsComposedModels
        .flatMap((composed) => this.cliFlagTypeService.listObjectFields(composed, model))
        .map((property) => ({
          ...property,
          name: property.wireName,
          location: ParameterLocation.body,
        }))
        .find(isField)
    );
  }

  /** A flag's use as shell words; a value that starts with a dash is joined to it, or it reads as a flag. */
  private toShellText({ flag, isFile, value }: ICliFlagUse): string {
    const text = isFile ? filePlaceholder : value;
    if (text === null) {
      return flag.replace(/=true$/u, '');
    }
    return `${flag}${text.startsWith('-') ? '=' : ' '}${toShellWord(text)}`;
  }

  /** The finding that says why the snippet is not written. */
  private toWarning(
    reason: string,
    typedCommand: string,
    { specPointer }: IMethodModel,
    valuePointer: string | null,
  ): ITargetWarning {
    return {
      code: testValueOmittedCode,
      specPointer: valuePointer ?? specPointer,
      description: `command ${typedCommand}: the snippet is not written, because ${reason}`,
    };
  }
}

import {
  documentStart,
  type IReadmeExampleRequestsConfig,
  type IReadmeExampleSlotConfig,
  type KeyPathService,
  type ReadmeExampleName,
  type ReadmeExampleSlotName,
  listReadmeExampleKeyTokens,
} from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { readmeMethodSlotRules } from '../constants/readme-method-slot-rules.constant.js';
import { listComposedBodyFields } from '../constants/composed-body.constant.js';
import { isSpreadBody, listSpreadBodyFields } from '../constants/whole-body-placement.constant.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IReadmeExampleScope } from '../interfaces/i-readme-example-scope.js';
import type { IReadmeExampleTarget } from '../interfaces/i-readme-example-target.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';

/** The config keys that lead to the README example slots (F34). */
const exampleSlotTokens = ['readme', 'example_requests'];

/**
 * Whether a type is itself a file (F15), not an object or list that holds one.
 *
 * @param type - a parameter's type.
 */
const isFileType = (type: TypeReference): boolean =>
  type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.file;

/** The slot whose `file_param` names the parameter the README writes a file into. */
const fileUploadsSlot: ReadmeExampleSlotName = 'file_uploads';

/**
 * Checks that each README example slot fits what the README does with it, and reports every
 * README example finding at its config key (F34; OD-61 points 5 and 7, OD-63 point 1).
 *
 * @remarks
 * - A `pagination` or `streaming` slot must call a method of that kind. Set on an SDK with no such
 *   method it is `Config/KeyNotApplicable` (Error); naming a method of another kind it is
 *   `ReadmeExample/MethodNotPaginated` or `ReadmeExample/MethodNotStreaming` (Warning). The example
 *   is kept either way, so the other keys it sets still count, and the README shows no call for it.
 * - An SDK with such methods whose config does not set the slot key gets
 *   `Readme/MissingPaginationSnippet` or `Readme/MissingStreamingSnippet` (Warning). A slot that is
 *   set but does not resolve has already been reported, so it raises neither.
 * - The README writes some values itself: the `file_uploads` file, into the parameter
 *   `file_param` names, and a dual-mode streaming method's discriminator (`stream: true`). Those
 *   count as given, so the example is not left out as missing them.
 * - A streaming method counts only when a generated target writes it as a stream (OD-70).
 */
export class ReadmeExampleFitService {
  /**
   * @param keyPathService - writes the key paths that locate the findings.
   */
  constructor(private readonly keyPathService: KeyPathService) {}

  /**
   * Reports each slot key the README needs but the config leaves out.
   *
   * @param requests - `readme.example_requests`, or `undefined` when the config has none.
   * @param scope - the methods of the SDK and where it reports.
   * @remarks
   * A finding sits at `readme.example_requests`, else at `readme`, else, for a config with neither,
   * at the start of the config file, naming the missing key.
   */
  reportMissingSnippets(
    requests: IReadmeExampleRequestsConfig | undefined,
    scope: IReadmeExampleScope,
  ): void {
    const { configDocument, collector } = scope.context;
    const missingRules = readmeMethodSlotRules.filter(
      (rule) =>
        requests?.[rule.slot] === undefined &&
        rule.hasMethod(scope.clientMethods, scope.resources, scope.generatedTargets),
    );
    if (missingRules.length === 0) {
      return;
    }
    const { positions } = configDocument;
    const examplesLocation =
      positions.positionOf(this.keyPathService.format(exampleSlotTokens)) ??
      positions.positionOf('readme');
    for (const rule of missingRules) {
      const keyPath = this.keyPathService.format([...exampleSlotTokens, rule.slot]);
      collector.add({
        code: rule.missingSnippetCode,
        severity: DiagnosticSeverity.warning,
        message: `The SDK has ${rule.methodKind} methods, but ${keyPath} is not set, so the README shows no ${rule.slot} call.`,
        location: {
          spec: null,
          config: examplesLocation ?? { file: configDocument.path, ...documentStart, keyPath },
          surface: null,
        },
        target: null,
        fix: `Set ${keyPath} to an endpoint of a ${rule.methodKind} method.`,
      });
    }
  }

  /**
   * Reports a `pagination` or `streaming` slot the README cannot show as a call of its kind.
   *
   * @param slot - the slot's name; any other slot is not checked.
   * @param target - the method the slot calls.
   * @param scope - the methods of the SDK, the generated targets and where it reports.
   */
  reportSlotFit(
    slot: ReadmeExampleName,
    target: IReadmeExampleTarget,
    scope: IReadmeExampleScope,
  ): void {
    const rule = readmeMethodSlotRules.find((candidate) => candidate.slot === slot);
    if (rule === undefined) {
      return;
    }
    const { generatedTargets } = scope;
    if (!rule.hasMethod(scope.clientMethods, scope.resources, generatedTargets)) {
      this.report(scope.context, 'Config/KeyNotApplicable', [slot], {
        severity: rule.keyNotApplicableSeverity,
        message: `The README example slot ${slot} is set, but no method of the SDK is ${rule.methodKind}, so the README has no ${slot} section to show it in.`,
        fix: rule.keyNotApplicableFix,
        target: null,
      });
    } else if (!rule.isMethodOfKind(target.method, generatedTargets)) {
      this.report(scope.context, rule.wrongMethodCode, [slot, 'endpoint'], {
        severity: DiagnosticSeverity.warning,
        message: `The README ${slot} example calls ${target.method.name}, which is not ${rule.methodKind}, so the README shows no call for it.`,
        fix: rule.wrongMethodFix,
        target: null,
      });
    }
  }

  /**
   * Resolves the `file_uploads` slot's `file_param` to the parameter the README writes a file into.
   *
   * @param slot - the slot's name; only `file_uploads` reads `file_param`.
   * @param request - the slot's keys over `default`'s.
   * @param method - the method the slot calls.
   * @param scope - the declared models and where it reports.
   * @returns the parameter's wire name; `null` when the README writes no file, which is reported:
   *   no `file_param` (`ReadmeExample/MissingParam`, OD-70, a `file_path` beside it included), one
   *   naming no parameter of the method (`ReadmeExample/UnknownProperty`), or one naming a
   *   parameter that is not itself a file (`ReadmeExample/InvalidParameter`). All three are Notes.
   * @remarks A spread body's variant fields are parameters too (Task 111), as are the fields of the
   *   models a body composes.
   */
  resolveFileParam(
    slot: ReadmeExampleName,
    request: IReadmeExampleSlotConfig,
    method: IMethodModel,
    { context, models }: IReadmeExampleScope,
  ): string | null {
    if (slot !== fileUploadsSlot) {
      return null;
    }
    const fileParam = request.file_param;
    if (fileParam === undefined) {
      const filePath =
        request.file_path === undefined
          ? ''
          : `, so file_path ${request.file_path} has no parameter to go in`;
      this.report(context, 'ReadmeExample/MissingParam', [slot, 'file_param'], {
        severity: DiagnosticSeverity.note,
        message: `The README file_uploads example sets no file_param${filePath}, and the README writes no file.`,
        fix: `Set file_param to the parameter of ${method.name} that takes the file.`,
        target: null,
      });
      return null;
    }
    const types = this.listParameterTypes(method, fileParam, models);
    if (types.some(isFileType)) {
      return fileParam;
    }
    this.report(
      context,
      types.length === 0 ? 'ReadmeExample/UnknownProperty' : 'ReadmeExample/InvalidParameter',
      [slot, 'file_param'],
      {
        severity: DiagnosticSeverity.note,
        message:
          types.length === 0
            ? `The README file_uploads example's file_param ${fileParam} is not a parameter of ${method.name}, so the README writes no file.`
            : `The README file_uploads example's file_param ${fileParam} is not a file parameter of ${method.name}: only a top-level parameter whose type is a file is supported, so the README writes no file.`,
        fix: `Name the parameter of ${method.name} that takes the file.`,
        target: null,
      },
    );
    return null;
  }

  /**
   * Lists the parameters whose value the README writes itself, which an example need not give.
   *
   * @param slot - the slot's name.
   * @param method - the method the slot calls.
   * @param fileParam - the resolved `file_param`, or `null`.
   * @returns a `streaming` slot's dual-mode discriminator, and the `file_uploads` file parameter.
   *   When the slot resolved no `file_param`, which is already reported, every file parameter of the
   *   method counts as written, so the same gap is not reported again as a missing file
   *   (OD-70).
   */
  listSuppliedParams(
    slot: ReadmeExampleName,
    method: IMethodModel,
    fileParam: string | null,
  ): readonly string[] {
    if (slot === 'streaming') {
      const discriminator = method.streaming?.paramDiscriminator ?? null;
      return discriminator === null ? [] : [discriminator];
    }
    if (slot !== fileUploadsSlot) {
      return [];
    }
    return fileParam === null
      ? method.parameters.filter(({ type }) => isFileType(type)).map(({ wireName }) => wireName)
      : [fileParam];
  }

  /**
   * Finds the types a parameter name has on a method: a parameter's, else each spread body
   * variant's field of that name (Task 111), and each composed model's.
   *
   * @returns the types; none when the method takes no such parameter.
   */
  private listParameterTypes(
    method: IMethodModel,
    wireName: string,
    models: readonly IModelDefinition[],
  ): readonly TypeReference[] {
    const parameter = method.parameters.find(
      (candidate) => candidate.wireName === wireName && !isSpreadBody(method, candidate),
    );
    return parameter === undefined
      ? [
          ...listSpreadBodyFields(method),
          ...listComposedBodyFields(method, models).map(({ property }) => property),
        ]
          .filter((field) => field.wireName === wireName)
          .map(({ type }) => type)
      : [parameter.type];
  }

  /**
   * Raises one finding at a key under a slot, or at the slot itself when the config does not write
   * that key (an inherited one, or an absent one).
   *
   * @param context - the config and the collector.
   * @param code - the finding's code.
   * @param keyNames - the slot's name, then the key names below it.
   * @param finding - its severity, message, fix and target.
   */
  report(
    context: IModelDeclarationContext,
    code: string,
    keyNames: readonly string[],
    finding: Pick<IDiagnostic, 'severity' | 'message' | 'fix' | 'target'>,
  ): void {
    const [slot = '', ...keyTokens] = keyNames;
    const { configDocument } = context;
    const slotTokens = [...exampleSlotTokens, ...listReadmeExampleKeyTokens(slot)];
    const keyLocation = this.keyPathService.locateConfigKey(configDocument, [
      ...slotTokens,
      ...keyTokens,
    ]);
    context.collector.add({
      ...finding,
      code,
      location:
        keyLocation.config === null
          ? this.keyPathService.locateConfigKey(configDocument, [...exampleSlotTokens, slot])
          : keyLocation,
    });
  }
}

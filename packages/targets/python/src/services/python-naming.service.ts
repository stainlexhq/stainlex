import {
  type ICasingModel,
  type INestedTypeNameModel,
  type IObjectTypeReference,
  type IUnionTypeReference,
  type ModelNamingService,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  DiagnosticSeverity,
  type ITargetWarning,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { toPythonName, toSnakeCaseByInitialisms } from '../constants/python-identifier.constant.js';
import { pythonKeywords, reservedTypeNames } from '../constants/python-keywords.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { pythonTypeRefusalRows } from '../constants/python-type-refusal-rows.constant.js';
import type { IResourceClassNames } from '../interfaces/i-resource-class-names.js';
import type { IStreamingSplitNames } from '../interfaces/i-streaming-split-names.js';

/** The catalogued code of a name Python does not allow (`diagnostics-catalogue.md`, Note). */
const nameNotAllowedCode = 'Python/NameNotAllowed';

/** The initialism whose words {@link idWordPattern} respells. */
const idInitialism = 'id';

/** The words {@link idWordPattern} respells, whose `custom_casings` PascalCase spelling wins over it. */
const idWords: readonly string[] = [idInitialism, 'ids'];

/**
 * An `Id` or `Ids` word after another word of a PascalCase type name, not followed by a lower-case
 * letter: the word Python writes as `ID` and `IDs` where the SDK model's casing leaves `Id` (481-T).
 *
 * @remarks
 * - The plural: O writes `route_ids_for_agency` as `RouteIDsForAgencyResource` and
 *   `RouteIDsForAgencyListResponse` (`O resources/route_ids_for_agency.py:23`,
 *   `types/route_ids_for_agency_list_response.py:14,22`, `api.md:151,161@b90fe1f`), and the same for
 *   `stop_ids_for_agency` (`O resources/stop_ids_for_agency.py:23`, `api.md:115,125@b90fe1f`).
 * - A camelCase wire word: O names the item of `nearbyStopIds` `…DataEntryNearbyStopID`
 *   (`O types/arrivals_and_departures_for_location_list_response.py:277@b90fe1f`), where the SDK
 *   model's casing, which splits words at underscores only, gives `NearbyStopId`.
 * - No Python pin (A, I, O, lithic, lumaai, H) has a class name with an `Id` or `Ids` word after
 *   another word, so nothing contradicts it. A leading or bare `Ids` has no pin and stays (UNCONFIRMED),
 *   as Go's plural rule leaves it (`go-naming.service.ts`). Other plural initialisms (`URLs`,
 *   `APIs`) have no pin either way and are not respelled (UNCONFIRMED).
 */
const idWordPattern = /(?<=.)Id(?=s?(?![a-z]))/g;

/**
 * Names everything the Python writer declares (resource classes, members, types and the modules
 * their files take), so each is spelled once, for the writer, the profile and the layout alike.
 *
 * @remarks
 * Sources are `I` (isaacus-python `12b6674`) and `O` (OneBusAway python-sdk `b90fe1f`), recorded in
 * `wiki/03-stainless-reference/python-output-observed-v1*.md`. A rule with no source is labelled
 * UNCONFIRMED where it is made.
 *
 * - Types and resource classes are PascalCase; a resource class takes the `Resource` suffix and an
 *   async twin the `Async` prefix (`EmbeddingsResource`, `AsyncEmbeddingsResource`;
 *   I resources/embeddings.py:27,120@12b6674; O resources/agency.py:23,77@b90fe1f). The suffix is
 *   per SDK: A has none (`Completions`, A resources/completions.py:28@40155da) and the config that
 *   decides it is UNCONFIRMED (F22; python-output-observed-v1-2, topic 6), so the stock I and O form
 *   is always written.
 * - A model's module is its name in snake_case, one file per model under `types/`
 *   (python-output-observed-v1.md, topic 1).
 * - Members are snake_case: a camelCase wire name becomes `agency_id`
 *   (O types/agencies_with_coverage_list_response.py:19@b90fe1f). A keyword takes a trailing
 *   underscore (`from_`; O types/shared/references.py:74,138@b90fe1f). A builtin is written as it is
 *   (`list`, `id`, `type`, `input`; O types/agencies_with_coverage_list_response.py:31,
 *   O types/agency_retrieve_response.py:15, O resources/search_for_route.py:47@b90fe1f).
 */
export class PythonNamingService {
  /**
   * @param modelNamingService - the SDK model's namer, which owns casing.
   */
  constructor(private readonly modelNamingService: ModelNamingService) {}

  /**
   * Names a resource property, method, argument or client option.
   *
   * @remarks
   * The trailing underscore on a keyword argument or option, and the snake-casing of an acronym run
   * (`stopIDs`), are UNCONFIRMED: only keyword properties and plain camelCase were observed.
   *
   * @param name - a config or wire name, such as `card_id` or `agencyId`.
   * @returns the snake_case name, `class_` for `class`.
   */
  toMemberName(name: string): string {
    const memberName = toPythonName(name);
    return pythonKeywords.includes(memberName) ? `${memberName}_` : memberName;
  }

  /**
   * Names an inline object's class: its path names joined (`INestedTypeNameModel.pathNames`), after
   * the root's name when the root is inline (M7 parity round 3).
   *
   * @remarks
   * - Under a component root, a declared model or a params or response type whose schema is a
   *   `$ref`, the name starts at the property: `Agency` (`O types/shared/references.py:29@b90fe1f`),
   *   `Usage` (`I types/embedding_response.py:21@12b6674`), `PeerRepresentation`
   *   (`H types/workspaces/session_get_context_response.py@9be4f056`, a `$ref` response), `Assets`
   *   (`L types/generation.py:42@6360134`) and the params `Concept` of L's `GenerationRequest` body
   *   (`L types/generation_create_params.py:56@6360134`).
   * - Under an inline root the root's name comes first:
   *   `VehiclesForAgencyListResponseDataListTripStatus`
   *   (`O types/vehicles_for_agency_list_response.py:48@b90fe1f`).
   * - A union variant carries the path of the property holding the union, then its own name:
   *   `RequestGenerationRequest` (`L types/generation.py:126@6360134`),
   *   `KeyframesFrame0GenerationReference` (`L types/generation_create_params.py:63@6360134`).
   *
   * @param nestedName - the object's nested name from the SDK model.
   * @returns the class name.
   */
  toNestedTypeName(nestedName: INestedTypeNameModel): string {
    const rootNames = nestedName.isComponentRoot ? [] : nestedName.parentNames.slice(0, 1);
    return [...rootNames, ...nestedName.pathNames].join('');
  }

  /**
   * Names the `TypeAlias` of a union a property holds when a variant is an inline object: the
   * property's path name, as its variants' names start (`Request: TypeAlias = Union[...]`,
   * `L types/generation.py:437@6360134`; `KeyframesFrame0`, `L types/generation_create_params.py:13@6360134`).
   * Every pin writes such a union as an alias, never inline (M7 parity round 3).
   *
   * @param union - the union.
   * @returns the alias name, or `null` for a union with no inline object variant, or one that is a
   *   named type's root, which is its own alias.
   */
  toUnionAliasName(union: IUnionTypeReference): string | null {
    const nestedName = union.variants
      .map(({ type }) => (type.kind === TypeReferenceKind.object ? type.nestedName : null))
      .find((name) => name !== null && name.pathNames.length > 1);
    return nestedName === undefined || nestedName === null
      ? null
      : this.toNestedTypeName({ ...nestedName, pathNames: nestedName.pathNames.slice(0, -1) });
  }

  /**
   * Names a declaration `PythonAnnotationService.listNestedDeclarations` returned, which always has a
   * name: an inline object's class name, or a union's alias name.
   *
   * @param declaration - the inline object or union.
   * @returns the name.
   * @throws UnwritableSdkModelException for one with no name.
   */
  requireNestedName(declaration: IObjectTypeReference | IUnionTypeReference): string {
    const name =
      declaration.kind === TypeReferenceKind.object
        ? declaration.nestedName && this.toNestedTypeName(declaration.nestedName)
        : this.toUnionAliasName(declaration);
    if (name === null) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        'an inline object',
        'no nested name',
        pythonTypeRefusalRows.unnamedInlineObject,
      );
    }
    return name;
  }

  /**
   * Names a declared model's params twin, the `TypedDict` a request sends it as: the model's name
   * and `Param` (`TextBlockParam`, A types/text_block_param.py:14@40155da).
   *
   * @param modelName - the model's PascalCase name.
   * @returns the twin's name.
   */
  toParamTypeName(modelName: string): string {
    return `${modelName}Param`;
  }

  /**
   * Names the four params types of a streaming method (A types/completion_create_params.py:26,
   * 108,116,136@40155da).
   *
   * @param baseName - the method's params type name, such as `CompletionCreateParams`.
   * @returns `<base>Base`, `<base>NonStreaming`, `<base>Streaming` and the union, `<base>`.
   */
  toStreamingSplitNames(baseName: string): IStreamingSplitNames {
    return {
      base: `${baseName}Base`,
      nonStreaming: `${baseName}NonStreaming`,
      streaming: `${baseName}Streaming`,
      union: baseName,
    };
  }

  /**
   * Names the module a type's file takes: its name in snake_case, a run of initialisms split into
   * its initialisms (`toSnakeCaseByInitialisms`; `IDNumber` is in `id_number`,
   * `I types/ilgs/v1/id_number.py:11@12b6674`).
   *
   * @param typeName - the type's PascalCase name, such as `CardDetail`.
   * @param casing - the SDK model's casing, whose initialisms split a capital run.
   * @returns the snake_case module name, such as `card_detail`.
   */
  toModuleName(typeName: string, casing: ICasingModel): string {
    return toSnakeCaseByInitialisms(typeName, casing.initialisms);
  }

  /**
   * Names a type or class.
   *
   * @remarks
   * A name that is a keyword is not renamed: no SDK shows how Stainless renames one (UNCONFIRMED),
   * so `findNameNote` reports it instead.
   *
   * @param name - a snake_case name, such as `card_detail`.
   * @param casing - the SDK model's casing.
   * @returns the PascalCase name, `CardDetail`.
   */
  toTypeName(name: string, casing: ICasingModel): string {
    return this.respellIdWords(this.modelNamingService.toPascalCase(name, casing), casing);
  }

  /**
   * Respells each `Id` or `Ids` word after another word of a type name as `ID` or `IDs`, as Python
   * writes them (`RouteIDsForAgencyListResponse`, `…NearbyStopID`; {@link idWordPattern}), while
   * `id` is one of the casing's initialisms.
   *
   * @remarks
   * - The writer respells every type name the SDK model holds with it
   *   (`PythonNamingOverrideService.applyNamingOverrides`), and every name it cases itself through
   *   {@link toTypeName}.
   * - A config that takes `id` out of the initialisms, or spells `id` or `ids` in PascalCase itself
   *   (`custom_casings`), keeps its own spelling, so the config still decides the casing (P1).
   * - The module name does not move: `toSnakeCaseByInitialisms` writes `IDs` and `Ids` alike as
   *   `ids`. So two names that differ only here are refused as a module clash
   *   (`PythonModelShapeFinder`), never merged.
   *
   * @param typeName - a PascalCase type name, such as `RouteIdsForAgencyListResponse`.
   * @param casing - the SDK model's casing.
   * @returns the name as Python writes it, such as `RouteIDsForAgencyListResponse`.
   */
  respellIdWords(typeName: string, casing: ICasingModel): string {
    const isConfigCased = casing.overrides.some(
      ({ word, pascal }) => idWords.includes(word) && pascal !== null,
    );
    return casing.initialisms.includes(idInitialism) && !isConfigCased
      ? typeName.replace(idWordPattern, 'ID')
      : typeName;
  }

  /**
   * Names a resource's sync class: its PascalCase name and `Resource` (UNCONFIRMED whether the
   * config can drop the suffix, see the class remarks).
   *
   * @param resourceName - the resource's snake_case config name.
   * @param casing - the SDK model's casing.
   * @returns the class name, such as `CardsResource`.
   */
  toResourceClassName(resourceName: string, casing: ICasingModel): string {
    return `${this.toTypeName(resourceName, casing)}Resource`;
  }

  /**
   * Names a resource's async twin: `Async` and its sync class name.
   *
   * @param resourceName - the resource's snake_case config name.
   * @param casing - the SDK model's casing.
   * @returns the class name, such as `AsyncCardsResource`.
   */
  toAsyncResourceClassName(resourceName: string, casing: ICasingModel): string {
    return `Async${this.toResourceClassName(resourceName, casing)}`;
  }

  /**
   * Names a pagination scheme's sync page class in `pagination.py`: `Sync` and the scheme's class name
   * (`A pagination.py:13@40155da`, `SyncPage`).
   *
   * @param pageClassName - the scheme's PascalCase class name, such as `CursorPage`.
   * @returns the class name, such as `SyncCursorPage`.
   */
  toSyncPageClassName(pageClassName: string): string {
    return `Sync${pageClassName}`;
  }

  /**
   * Names a pagination scheme's async page class in `pagination.py`: `Async` and the scheme's class
   * name (`A pagination.py:50@40155da`, `AsyncPage`).
   *
   * @param pageClassName - the scheme's PascalCase class name, such as `CursorPage`.
   * @returns the class name, such as `AsyncCursorPage`.
   */
  toAsyncPageClassName(pageClassName: string): string {
    return `Async${pageClassName}`;
  }

  /**
   * Names the six classes of a resource's module: the sync class, its async twin, and each one's
   * `WithRawResponse` and `WithStreamingResponse` wrapper, the suffixes added to the class name
   * (`O resources/agency.py:23,77,131,140,149,158@b90fe1f`,
   * `I resources/embeddings.py:27,120@12b6674`).
   *
   * @param resourceName - the resource's snake_case config name.
   * @param casing - the SDK model's casing.
   * @returns the names, such as `CardsResource` and `AsyncCardsResourceWithRawResponse`.
   */
  toResourceClassNames(resourceName: string, casing: ICasingModel): IResourceClassNames {
    const sync = this.toResourceClassName(resourceName, casing);
    const async = this.toAsyncResourceClassName(resourceName, casing);
    return {
      sync,
      async,
      rawResponse: `${sync}WithRawResponse`,
      asyncRawResponse: `${async}WithRawResponse`,
      streamingResponse: `${sync}WithStreamingResponse`,
      asyncStreamingResponse: `${async}WithStreamingResponse`,
    };
  }

  /**
   * Unreachable: the skeleton writes no paginated method. A Python page class is named by scheme
   * (`SyncPage`, `AsyncPage`; A pagination.py:13,50@40155da), not by item, so there is no alias to
   * name; how a page is written is M5's pagination work.
   *
   * @param itemModelName - the page's item model.
   * @throws UnwritableSdkModelException always.
   */
  toPageAliasName(itemModelName: string): never {
    throw new UnwritableSdkModelException(
      pythonTarget,
      `the page of ${itemModelName}`,
      'pagination',
    );
  }

  /**
   * Finds why a model's name cannot be a Python class: it is one of the keywords spelled like a type
   * (`False`, `None`, `True`; D46's `reservedTypeNames`).
   *
   * @remarks
   * The trigger is the catalogue's one line, "A name is not allowed in Python"; which names Stainless
   * counts beyond keywords is UNCONFIRMED.
   *
   * The finding is raised as catalogued, a Note, and the model is refused beside it because its
   * renaming rule is UNCONFIRMED (`PythonUnwritableShapeFinder`, task 417).
   *
   * @param typeName - a declared model's PascalCase name.
   * @param specPointer - the JSON pointer of the model's spec node, or `null`.
   * @returns the finding, or `null` when the name is allowed.
   */
  findNameNote(typeName: string, specPointer: string | null): ITargetWarning | null {
    return reservedTypeNames.includes(typeName)
      ? {
          code: nameNotAllowedCode,
          severity: DiagnosticSeverity.note,
          specPointer,
          description: `model ${typeName}: the name is a Python keyword`,
        }
      : null;
  }
}

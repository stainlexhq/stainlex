import {
  type IClientModel,
  type IClientOptionModel,
  type ICasingModel,
  type ICustomCasingModel,
  type IEnvironmentModel,
  type IMethodModel,
  type IModelDefinition,
  type ISdkModel,
  type ModelNamingService,
  defaultInitialisms,
} from '@stainlex/sdk-model';
import { ModelRenameService } from '@stainlex/writer-kit';

import {
  goCasingOverridesBySurface,
  goEnumValueCasingOverridesBySurface,
  goEnumValueInitialismsBySurface,
  goInitialismsBySurface,
} from '../constants/go-initialisms.constant.js';
import { goKeywords } from '../constants/go-keywords.constant.js';
import { goMethodNameOverrides } from '../constants/go-method-names.constant.js';
import { goAutoPagingSuffix } from '../constants/go-pagination.constant.js';
import { goStreamingMethodSuffix, isStreamOnly } from '../constants/go-streaming.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import {
  isWrittenEnvironment,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import type { IGoClientFunctionCollision } from '../interfaces/i-go-client-function-collision.js';
import type { IGoMethodNameCollision } from '../interfaces/i-go-method-name-collision.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import { GoFileNameService } from './go-file-name.service.js';

/** What an enum value may hold: letters, digits and the separators Go drops, starting alphanumeric. */
const enumValuePattern = /^[A-Za-z0-9][A-Za-z0-9\-_.:/ @]*$/;

/** The separators dropped from an enum value (`-_.:/ @`). */
const enumValueSeparatorPattern = /[-_.:/ @]+/;

/** A digit-leading first segment as lithic-go shows one: digits, then capitals only. */
const observedDigitLeadingSegmentPattern = /^[0-9]+[A-Z]*$/;

/** A name that starts with a digit. */
const digitStartPattern = /^[0-9]/;

/** A segment of digits only. */
const digitOnlyPattern = /^[0-9]+$/;

/** A name that ends with a digit. */
const digitEndPattern = /[0-9]$/;

/**
 * A lower-case letter or digit followed by a capital: a camelCase hump, split before the shared namer
 * cases a name. It is the boundary of the SDK model's `toPropertySnakeName`
 * (`packages/sdk-model/src/constants/property-snake-name.constant.ts`), without its lower-casing, so
 * a capital run stays one word as written (`ETag`, `URLPath`).
 */
const camelHumpPattern = /([a-z0-9])([A-Z])/g;

/**
 * A plural `ids` word that has a word before it, as PascalCase writes it (`RouteIds`, `RouteIdsForAgency`),
 * which Go writes whole (`RouteIDs`, `RouteIDsForAgency`). Pins: O's `routeIds` and `stopIds` fields
 * (O:shared/shared.go:409, O:scheduleforroute.go:125@f279718), its `route_ids_for_agency` resource
 * (O:routeidsforagency.go:18-31@f279718), K's `player_ids` (K:recipientchanneldata.go:74@4b86a0d) and L's
 * `network_claim_ids` (L:dispute.go:229@008aeaf). A leading or bare `ids` has no pin, so it stays `Ids`.
 */
const pluralIdsWordPattern = /(?<=.)Ids(?![a-z])/g;

/** A word written in capitals, such as `DAY`, which is cased as a word (`Day`). */
const screamingWordPattern = /^[A-Z][A-Z0-9]*$/;

/**
 * Names everything the Go writer declares, with the SDK model's overrides, so every Go name and every
 * other target's name of the same thing come from one set of overrides.
 *
 * @remarks
 * Exported names are PascalCase with the Go initialisms upper-cased (`api_key` gives `APIKey`,
 * `card_id` gives `CardID`), as go-output-observed-v1 records ("Naming"); a local name is camelCase
 * (`cardID`). The initialisms are the observed closed list of the surface
 * (`goInitialismsBySurface`), adjusted by the config's `custom_casings`. `toTitleWords` and
 * `toResourceTypePrefix` read the same casing.
 */
export class GoNamingService {
  /** Names each resource's files, no two alike. */
  readonly goFileNameService = new GoFileNameService(this);

  /**
   * @param modelNamingService - the SDK model's namer, which owns casing and singularising.
   * @param modelRenameService - renames declared models everywhere the SDK model names them;
   *   stateless, so one of its own by default.
   */
  constructor(
    private readonly modelNamingService: ModelNamingService,
    private readonly modelRenameService: ModelRenameService = new ModelRenameService(),
  ) {}

  /**
   * Gives back each declared model the name the SDK model's class-clash rename took from it
   * (`IModelDefinition.nameBeforeClassRename`), everywhere the model is named, so Go writes
   * `ChannelData` where TypeScript writes `ChannelData2`.
   *
   * @remarks
   * A Go service is always `<Name>Service`, so a model never shares a resource's Go name, and the
   * Go pins keep the name in both shapes the rename covers (task 639 Go 4d):
   * - a model declared on a resource and named like its sub-resource's class:
   *   `type SnapshotSchedule struct` beside `InstanceSnapshotScheduleService`
   *   (H:instance.go:1184, instancesnapshotschedule.go:24@8dd4897), which the SDK model renames only
   *   when another resource shares the class name of the model's own (`isNameKeptBesideClass`);
   * - a model declared on a sub-resource and named like its own class: `type ChannelData struct`
   *   beside `RecipientChannelDataService` (K:recipientchanneldata.go:20, 34@4b86a0d).
   * The SDK model's `Name/Collision` warning for the rename is still raised: it is right for
   * TypeScript, and the SDK model is shared. Only declared models are restored: an inferred method
   * type name or a V2 shared name numbered against a class keeps its number (no pin shows either).
   *
   * @param model - the SDK model.
   * @returns the model as Go names it: the same model when nothing was renamed.
   */
  toModelWithDeclaredClassNames(model: ISdkModel): ISdkModel {
    return this.modelRenameService.renameModels(
      model,
      new Map(
        model.models.flatMap(({ name, nameBeforeClassRename }): Array<[string, string]> =>
          nameBeforeClassRename === null ? [] : [[name, nameBeforeClassRename]],
        ),
      ),
    );
  }

  /**
   * Names the params model of each model a method's request names (`ModelRenameService.nameParamsModels`).
   *
   * @param method - a method of the SDK model.
   * @param models - the declared models, which hold the `param_model` links.
   * @returns the method, whose request types are the ones Go writes.
   */
  toMethodWithParamsModels(
    method: IMethodModel,
    models: readonly IModelDefinition[],
  ): IMethodModel {
    return this.modelRenameService.nameParamsModels(method, models);
  }

  /**
   * Names an exported identifier: a field, a type or an option.
   *
   * @param name - a snake_case or camelCase name, for example `api_key` or `volumeId`.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the PascalCase name, `APIKey`; `volumeId` is `VolumeID` (`AgencyID` for `agencyId`,
   *   O:agencieswithcoverage.go:92@f279718; `FareURL` for `fareUrl`, O:agency.go:101@f279718). A
   *   plural `ids` word after another is written whole: `routeIds` is `RouteIDs`; a bare or leading `ids` is `Ids`.
   */
  toExportedName(name: string, namingContext: IGoNamingContext): string {
    return this.writePluralIds(
      this.modelNamingService.toPascalCase(
        this.splitCamelHumps(name),
        this.toGoCasing(namingContext),
      ),
    );
  }

  /**
   * Names the item of a list property, exported and singular: `situations` gives `Situation`,
   * `nearbyStopIds` gives `NearbyStopID` (O:shared/shared.go:12,
   * O:arrivalsanddeparturesforlocation.go:95@f279718), through the shared namer's singular.
   *
   * @param wireName - the list property's wire name.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the PascalCase singular name.
   */
  toListItemName(wireName: string, namingContext: IGoNamingContext): string {
    const singular = this.modelNamingService.singularise(wireName, this.toGoCasing(namingContext));
    return this.toExportedName(singular, namingContext);
  }

  /**
   * Names a local identifier, such as a method's positional argument.
   *
   * @param name - a snake_case or camelCase name, for example `card_id` or `volumeId`.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the camelCase name, `cardID`; `volumeId` is `volumeID` (H:instancevolume.go:38@8dd4897).
   *   A Go keyword (`type`) takes a trailing underscore (`type_`), the convention of Go's own
   *   source; Stainless's own spelling is UNCONFIRMED.
   */
  toLocalName(name: string, namingContext: IGoNamingContext): string {
    const localName = this.modelNamingService.toCamelCase(
      this.splitCamelHumps(name),
      this.toGoCasing(namingContext),
    );
    return goKeywords.includes(localName) ? `${localName}_` : localName;
  }

  /**
   * Writes a name as capitalised words, for prose.
   *
   * @param name - a snake_case name, for example `api_key`.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns `API Key`.
   */
  toTitleWords(name: string, namingContext: IGoNamingContext): string {
    return this.modelNamingService.toCapitalWords(name, this.toGoCasing(namingContext));
  }

  /**
   * Names a resource's type prefix: each name of its path singular and PascalCase, joined (`cards`
   * gives `Card`, `instances.volumes` gives `InstanceVolume`), as `ImageService` and
   * `ImageNewParams` are named for `images` (H:image.go:42@8dd4897) and `InstanceVolumeService`
   * and `InstanceVolumeAttachParams` for `instances.volumes` (H:instancevolume.go:24, 69@8dd4897).
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the prefix.
   */
  toResourceTypePrefix(resourcePath: readonly string[], namingContext: IGoNamingContext): string {
    return this.writePluralIds(
      this.modelNamingService.resolveTypePrefix(
        resourcePath,
        false,
        true,
        this.toGoCasing(namingContext),
      ),
    );
  }

  /**
   * Names a resource's service type, `<Prefix>Service` (H:health.go:22@8dd4897).
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns for example `CardService`.
   */
  toServiceName(resourcePath: readonly string[], namingContext: IGoNamingContext): string {
    return `${this.toResourceTypePrefix(resourcePath, namingContext)}Service`;
  }

  /**
   * Names a resource's files, before any clash: its type prefix lower-cased (`card`;
   * go-output-observed-v1, "Repository layout"). `GoFileNameService` gives the paths.
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the name, without `.go`.
   */
  toResourceFileStem(resourcePath: readonly string[], namingContext: IGoNamingContext): string {
    return this.toResourceTypePrefix(resourcePath, namingContext).toLowerCase();
  }

  /**
   * Names a resource's service constructor, `New<Prefix>Service` (H:health.go:22@8dd4897).
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns for example `NewCardService`.
   */
  toServiceConstructorName(
    resourcePath: readonly string[],
    namingContext: IGoNamingContext,
  ): string {
    return `New${this.toServiceName(resourcePath, namingContext)}`;
  }

  /**
   * Names the constant of an enum value, `<EnumTypeName><PascalValue>`: the separators `-_.:/ @` are
   * dropped, the next letter is capitalised and digits stay, joined by `_` where one digit meets
   * another (`claude-opus-4-6` gives `ModelClaudeOpus4_6`; go-output-observed-v1, "Naming").
   *
   * @remarks
   * A digit-leading value takes the form lithic-go v0.116.0 shows, the type name and the value with no
   * property name between: `7D` gives `Interval7D`, `2_DAY` gives `ShippingMethod2Day` and
   * `3DS_AUTHENTICATED` gives `...3DSAuthenticated` (L:authrulev2.go:3005-3007, L:card.go:1436 and
   * L:transaction.go:315@008aeaf; ruling ON-50), on v1 only; on v2 the value is refused. Its first segment is kept as written, digits then
   * capitals, as in those three. The casing of any other digit-leading value (`5m`) is UNCONFIRMED, so it
   * is refused, never guessed; so is a value with a character outside letters, digits and the dropped
   * separators. The `_` joined between a digit-ending type name and a digit-leading segment is
   * UNCONFIRMED (`Base64` and `2_DAY` give `Base64_2Day`), as it is after a separator other than `-`. The v2 form (`CacheControlEphemeralTTLTTL5m`, A:message.go:509-513@80df704) rests on one
   * SDK and is not written.
   *
   * @param enumTypeName - the enum's Go type name, for example `ShippingMethod`.
   * @param value - the enum value as the spec writes it, for example `2_DAY`.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the constant's name, or `null` when the value's name is not one an SDK shows, which the
   *   caller reports as `Go/NameNotAllowed` and refuses.
   */
  toEnumConstantName(
    enumTypeName: string,
    value: string,
    namingContext: IGoNamingContext,
  ): string | null {
    if (!enumValuePattern.test(value)) {
      return null;
    }
    const segments = value.split(enumValueSeparatorPattern).filter((segment) => segment !== '');
    const [firstSegment = ''] = segments;
    const isDigitLeading = digitStartPattern.test(firstSegment);
    if (isDigitLeading && !this.isDigitLeadingSegmentWritten(firstSegment, namingContext.surface)) {
      return null;
    }
    const goCasing = this.toGoCasing(
      namingContext,
      goEnumValueInitialismsBySurface.get(namingContext.surface),
      goEnumValueCasingOverridesBySurface.get(namingContext.surface),
    );
    const setOffSegments = segments.map(
      (_, index) =>
        namingContext.surface === GoSurface.v2 && this.isSetOffDigitSegment(segments, index),
    );
    const words = segments.map((segment, index) =>
      isDigitLeading && index === 0 ? segment : this.toEnumWord(segment, goCasing),
    );
    return words.reduce(
      (name, word, index) =>
        `${name}${this.isEnumWordJoined(name, word, setOffSegments, index) ? '_' : ''}${word}`,
      enumTypeName,
    );
  }

  /**
   * Names a method: a leading `create` word is `New` and a leading `retrieve` word `Get`, the rest
   * PascalCase (see `goMethodNameOverrides`): `create_from_archive` is `NewFromArchive`
   * (H:volume.go:76@8dd4897), `retrieve_signals` `GetSignals` (L:account.go:98@008aeaf; config
   * name from lithic-python api.md:42), `retrieve_metadata` `GetMetadata` (A:betafile.go:106@80df704).
   *
   * @param methodName - the method's snake_case config name.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns the method's Go name.
   */
  toMethodName(methodName: string, namingContext: IGoNamingContext): string {
    const [leadingWord = '', ...otherWords] = methodName.split('_');
    const leadingName = goMethodNameOverrides.get(leadingWord);
    if (leadingName === undefined) {
      return this.toExportedName(methodName, namingContext);
    }
    const rest = otherWords.join('_');
    return rest === '' ? leadingName : `${leadingName}${this.toExportedName(rest, namingContext)}`;
  }

  /**
   * Groups the methods whose Go names collide, as `retrieve` and `get` both name `Get`
   * (`goMethodNameOverrides`). A streaming method declares `<Method>Streaming`, and its plain name
   * only when a param switches it (`isStreamOnly`).
   *
   * @param methods - a resource's written methods.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns each Go name two or more methods share, with their config names, in config order.
   */
  listMethodNameCollisions(
    methods: readonly IMethodModel[],
    namingContext: IGoNamingContext,
  ): IGoMethodNameCollision[] {
    const namesByGoName = new Map<string, string[]>();
    const declare = (goName: string, name: string): void => {
      namesByGoName.set(goName, [...(namesByGoName.get(goName) ?? []), name]);
    };
    for (const method of methods) {
      const { name, pagination, streaming } = method;
      const goName = this.toMethodName(name, namingContext);
      if (!isStreamOnly(method)) {
        declare(goName, name);
      }
      if (streaming !== null) {
        declare(`${goName}${goStreamingMethodSuffix}`, `${name} (streaming)`);
      }
      if (pagination !== null) {
        declare(`${goName}${goAutoPagingSuffix}`, `${name} (auto-paging)`);
      }
    }
    return [...namesByGoName]
      .filter(([, methodNames]) => methodNames.length > 1)
      .map(([goName, methodNames]) => ({ goName, methodNames }));
  }

  /**
   * Names a method's params type, `<Prefix><Method>Params`, after the Go method name
   * (`ImageNewParams`, H:image.go:148@8dd4897).
   *
   * @param resourcePath - the resource's snake_case config names, from the top-level resource down.
   * @param methodName - the method's snake_case config name.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns for example `CardNewParams`.
   */
  toParamsTypeName(
    resourcePath: readonly string[],
    methodName: string,
    namingContext: IGoNamingContext,
  ): string {
    const prefix = this.toResourceTypePrefix(resourcePath, namingContext);
    return `${prefix}${this.toMethodName(methodName, namingContext)}Params`;
  }

  /**
   * Names the struct of a method's own response, `<Prefix><Method>Response`, after the Go method
   * name as its params type is: `HealthCheckResponse` (H:health.go:36, 43@8dd4897),
   * `BetaSkillNewResponse` (A:betaskill.go:48, 117@80df704), `AgencyGetResponse` (O:agency.go:38,
   * 49@f279718).
   *
   * The one lookup of the name, for both surfaces' `toMethodResponse` and a paged method's item
   * (`PaginationSchemeService.toPagedTypes`, M18 task 1434).
   *
   * @param method - a method.
   * @param model - the SDK model, whose written resources hold the method.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns for example `HealthCheckResponse`; `null` when no written resource holds the method.
   */
  resolveMethodResponseTypeName(
    method: IMethodModel,
    model: ISdkModel,
    namingContext: IGoNamingContext,
  ): string | null {
    const resource = listWrittenResources(model.resources).find(({ methods }) =>
      methods.includes(method),
    );
    if (resource === undefined) {
      return null;
    }
    const prefix = this.toResourceTypePrefix(resource.resourcePath, namingContext);
    return `${prefix}${this.toMethodName(method.name, namingContext)}Response`;
  }

  /**
   * Names the option function that sets a client option, `With<Option>` (H:option/requestoption.go:270@8dd4897).
   *
   * @param option - the client option.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns for example `WithAPIKey`.
   */
  toOptionFunctionName(option: IClientOptionModel, namingContext: IGoNamingContext): string {
    return `With${this.toExportedName(option.name, namingContext)}`;
  }

  /**
   * Names the option function that selects an environment, `WithEnvironment<Name>`
   * (H:option/requestoption.go:265@8dd4897).
   *
   * @param environment - the environment.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns for example `WithEnvironmentProduction`.
   */
  toEnvironmentFunctionName(
    environment: IEnvironmentModel,
    namingContext: IGoNamingContext,
  ): string {
    return `WithEnvironment${this.toExportedName(environment.name, namingContext)}`;
  }

  /**
   * Describes the option-package functions that take one Go name, which Go cannot declare twice: an
   * environment's `WithEnvironment<Name>` and an option's `With<Option>` share package `option` on
   * both surfaces. Only the environments the client writes are counted, so one whose URL holds a
   * `{variable}` is left out, as `GoClientOptionsService` leaves it out.
   *
   * @param client - the client model.
   * @param namingContext - the SDK model's casing and the Go surface.
   * @returns one collision per shared name, described for example as `client functions environment
   *   sandbox and option environment_sandbox, both written as WithEnvironmentSandbox`, with the
   *   config key of what clashes.
   */
  listClientFunctionNameCollisions(
    client: Pick<IClientModel, 'environments' | 'options'>,
    namingContext: IGoNamingContext,
  ): IGoClientFunctionCollision[] {
    const subjectsByGoName = new Map<string, string[]>();
    const declare = (goName: string, subject: string): void => {
      subjectsByGoName.set(goName, [...(subjectsByGoName.get(goName) ?? []), subject]);
    };
    for (const environment of client.environments.filter(isWrittenEnvironment)) {
      declare(
        this.toEnvironmentFunctionName(environment, namingContext),
        `environment ${environment.name}`,
      );
    }
    for (const option of client.options) {
      declare(this.toOptionFunctionName(option, namingContext), `option ${option.name}`);
    }
    return [...subjectsByGoName]
      .filter(([, subjects]) => subjects.length > 1)
      .map(([goName, subjects]) => ({
        description: `client functions ${subjects.join(' and ')}, both written as ${goName}`,
        configKeyPath: subjects.every((subject) => subject.startsWith('environment '))
          ? 'environments'
          : 'client_settings.opts',
      }));
  }

  /**
   * Whether the first segment of a digit-leading value has a name an SDK shows: only on v1, and only
   * digits then capitals. v2 inserts the property name instead (`CacheControlEphemeralTTLTTL5m`,
   * A:message.go:509-513@80df704), a form whose rule is UNCONFIRMED, so v2 refuses.
   */
  private isDigitLeadingSegmentWritten(firstSegment: string, surface: GoSurface): boolean {
    return surface === GoSurface.v1 && observedDigitLeadingSegmentPattern.test(firstSegment);
  }

  /**
   * Whether an `_` is written before the enum word at `index`: between a name ending in a digit and a
   * digit-leading word (`Opus4_6`), and around a digit-only segment `setOffSegments` marks, which is v2
   * only (see {@link isSetOffDigitSegment}).
   */
  private isEnumWordJoined(
    name: string,
    word: string,
    setOffSegments: readonly boolean[],
    index: number,
  ): boolean {
    return (
      (digitEndPattern.test(name) && digitStartPattern.test(word)) ||
      setOffSegments[index] === true ||
      setOffSegments[index - 1] === true
    );
  }

  /**
   * Whether the digit-only segment at `position` is set off with an `_` on each side: `claude-3-haiku-20240307`
   * gives `Claude_3_Haiku_20240307` (A:message.go:4058@80df704). A run of digit-only segments is not
   * (`opus-4-6` gives `Opus4_6`, `opus-4-20250514` gives `Opus4_20250514`), nor is a lone trailing one
   * (`tool_search_tool_regex_20251119` gives `...Regex20251119`, A:message.go:7070@80df704) unless an
   * earlier lone segment already was (`Haiku_20240307`).
   *
   * @remarks
   * UNCONFIRMED as a rule: it fits the A and H constants of the census, and the trailing clause rests
   * on `Haiku_20240307` alone. v1 shows none of it (lithic-go `GreaterThan30Days`, `Bulk2Day`), so v1
   * never writes it.
   */
  private isSetOffDigitSegment(segments: readonly string[], position: number): boolean {
    const isLone = (at: number): boolean =>
      digitOnlyPattern.test(segments[at] ?? '') &&
      !digitOnlyPattern.test(segments[at - 1] ?? '') &&
      !digitOnlyPattern.test(segments[at + 1] ?? '');
    return (
      isLone(position) &&
      (position < segments.length - 1 || segments.slice(0, position).some((_, at) => isLone(at)))
    );
  }

  /**
   * Splits a camelCase name at its humps (`volumeId` gives `volume_Id`), each word keeping its own
   * casing, so the shared namer, which splits only on separators, sees `Id` as a word and the Go
   * initialisms apply. The shared namer is not changed, so no other target's names move.
   * UNCONFIRMED: it runs on every exported name, so a camelCase config key (`apiKey`) gives
   * `WithAPIKey`. A has `WithAPIKey` (A:option/requestoption.go:272@80df704), but from the
   * snake_case setting `api_key`, so the camelCase case is unpinned.
   */
  private splitCamelHumps(name: string): string {
    return name.replace(camelHumpPattern, '$1_$2');
  }

  /** Writes each plural `ids` word after another word whole (`RouteIds` is `RouteIDs`), see {@link pluralIdsWordPattern}. */
  private writePluralIds(pascalName: string): string {
    return pascalName.replace(pluralIdsWordPattern, 'IDs');
  }

  /** Cases one enum value segment: a word in capitals (`DAY`) as a word, any other as written. */
  private toEnumWord(segment: string, goCasing: ICasingModel): string {
    const word = screamingWordPattern.test(segment) ? segment.toLowerCase() : segment;
    return this.modelNamingService.toPascalCase(word, goCasing);
  }

  /**
   * Builds the casing Go names with: the surface's initialisms and `extraInitialisms`, less the default
   * initialisms the config removed and plus those it added; the overrides are the config's own, then
   * the surface's (`goCasingOverridesBySurface`), then `extraOverrides`, so a config override wins.
   */
  private toGoCasing(
    namingContext: IGoNamingContext,
    extraInitialisms: readonly string[] = [],
    extraOverrides: readonly ICustomCasingModel[] = [],
  ): ICasingModel {
    const { casing, surface } = namingContext;
    const added = casing.initialisms.filter((word) => !defaultInitialisms.includes(word));
    const removed = defaultInitialisms.filter((word) => !casing.initialisms.includes(word));
    const initialisms = [...(goInitialismsBySurface.get(surface) ?? []), ...extraInitialisms]
      .filter((word) => !removed.includes(word))
      .concat(added);
    const goOverrides = goCasingOverridesBySurface.get(surface) ?? [];
    return { initialisms, overrides: [...casing.overrides, ...goOverrides, ...extraOverrides] };
  }
}

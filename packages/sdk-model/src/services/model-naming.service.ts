import type { ICasingConfig, ICustomCasingConfig, IStainlessConfig } from '@stainlex/config';

import { defaultInitialisms } from '../constants/default-initialisms.constant.js';
import {
  clientResourceName,
  reservedNamePrefix,
} from '../constants/reserved-resource-names.constant.js';
import { toPropertySnakeName } from '../constants/property-snake-name.constant.js';
import type { ICasingModel } from '../interfaces/i-casing-model.js';
import type { IConfigKeyOrder } from '../interfaces/i-config-key-order.js';
import type { ICustomCasingModel } from '../interfaces/i-custom-casing-model.js';
import type { IModelDeclarationSource } from '../interfaces/i-model-declaration-source.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';

/**
 * A model link: one or more resource names, then the model's config name, joined by dots. Names are
 * non-empty and hold no dot or white space.
 */
const modelLinkPattern = /^[^.\s]+(?:\.[^.\s]+)+$/;

/** Splits a config name into words: snake_case, kebab-case or spaces. */
const wordSeparatorPattern = /[^A-Za-z0-9]+/;

/**
 * A hump of a camelCase title: a run of capitals before a capitalised word, or one word.
 *
 * @remarks
 * Not `toPropertySnakeName`'s `camelBoundaryPattern`, which splits a property name only where a
 * lower-case letter or digit meets a capital, so `userID` stays two words and `URLPath` one. A title
 * needs capital runs split too (`CustomerPOBox` is `Customer`, `PO`, `Box`), and a property name
 * must keep the wire casing's own words, so the two rules differ on purpose and neither may replace
 * the other.
 */
const humpPattern = /[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+/g;

/** Endings that look plural but are already singular (`status`, `business`, `analysis`). */
const singularEndingPattern = /(?:ss|us|is)$/;

/** Plural endings that drop `es` rather than `s` (`addresses`, `boxes`, `batches`, `wishes`). */
const esPluralPattern = /(?:ss|x|ch|sh)es$/;

/** A word that is its own plural, observed in `FileMetadataPage` (F13). */
const uncountableWord = 'metadata';

/** Endings that take `es` in the plural: `MessageBatch` is `MessageBatches` (F13). */
const esEndingPattern = /(?:s|x|z|ch|sh)$/i;

/** A consonant and `y`, which becomes `ies` in the plural (UNCONFIRMED, D38). */
const consonantYPattern = /[^aeiou]y$/i;

/** How the words of a multi-word override term are joined into one: `fine_tune`. */
const termWordJoiner = '_';

/**
 * Names the types of the SDK model and cases words for every namer: model names, params and response
 * type names, the client class name, and the casing a target writer applies to the rest (F7).
 *
 * @remarks
 * Naming types is the normaliser's job (F7), so type names reach the SDK model already PascalCase
 * and every target writer uses them as they are. Resource, method and parameter names are left in
 * their config or wire spelling, for each target writer to case in its own idiom with the same
 * {@link ICasingModel} through {@link toCamelCase}, {@link toPascalCase} and {@link toCapitalWords}.
 *
 * Casing a word: a `custom_casings` override wins, then an initialism is upper-cased, then the first
 * letter is capitalised. A multi-word override term (`fine_tune`) is matched against consecutive
 * words, longest first. This is the only place a resource name is singularised (`accounts` becomes
 * `Account`); Stainless's exact derivation is UNCONFIRMED (F7, inferred names), and an override's
 * `{singular, plural}` pair replaces the rule for its plural word.
 */
export class ModelNamingService {
  /**
   * Reads `custom_casings` into the casing model.
   *
   * @param config - the validated config.
   * @param keyOrder - the config's key order, which the overrides keep.
   * @returns the initialisms and overrides every namer applies.
   */
  buildCasing(config: IStainlessConfig, keyOrder: IConfigKeyOrder): ICasingModel {
    const terms = keyOrder.listChildNames(['custom_casings']);
    const listFlagged = (flag: boolean): string[] =>
      terms
        .filter((term) => {
          const value = config.custom_casings?.[term];
          return typeof value === 'object' && value.initialism === flag;
        })
        .map((term) => this.toTermWord(term));
    const removed = listFlagged(false);
    return {
      initialisms: [
        ...defaultInitialisms.filter((word) => !removed.includes(word)),
        ...listFlagged(true).filter((word) => !defaultInitialisms.includes(word)),
      ],
      overrides: terms.flatMap((term) => {
        const value = config.custom_casings?.[term];
        return value === undefined ? [] : this.toOverrides(this.toTermWord(term), value);
      }),
    };
  }

  /**
   * Writes the dotted link to a declared model: its resource's names from the top, then its config
   * name, for example `$shared.address` or `accounts.cards.card`.
   *
   * @param resourcePath - the declaring resource's snake_case names from the top.
   * @param configName - the model's snake_case config name.
   * @returns the link, as an alias's `to`, a `param_model` and an `x-stainless-model` path spell
   *   it.
   * @remarks
   * Only the one-resource form `<resource>.<model>` is cited (openapi-extensions.md, and
   * `$resource.$model` in config-reference-resources.md). The form through sub-resources,
   * `<resource>.<subresource>.<model>`, extends it in the order of dotted method paths and is
   * UNCONFIRMED (D38, ruling T31-a).
   */
  formatModelLink(resourcePath: readonly string[], configName: string): string {
    return [...resourcePath, configName].join('.');
  }

  /**
   * Splits a dotted model link into its resource path and model name; the inverse of
   * {@link formatModelLink}, with the same UNCONFIRMED nested form.
   *
   * @param link - the link as written.
   * @returns the resource path and config name, or `null` when it is not a dotted link of at least
   *   a resource and a model.
   */
  parseModelLink(
    link: string,
  ): Pick<IModelDeclarationSource, 'resourcePath' | 'configName'> | null {
    if (!modelLinkPattern.test(link)) {
      return null;
    }
    const names = link.split('.');
    return { resourcePath: names.slice(0, -1), configName: names.at(-1) ?? '' };
  }

  /**
   * Names the type prefix of a resource's inferred types.
   *
   * @param resourceNames - the resource's snake_case name, after its ancestors' from the top.
   * @param isStandalone - `standalone_api: true`, which drops the resource's ancestors.
   * @param isNamespaced - `use_namespace_in_type_names: true`, which keeps the ancestors.
   * @param casing - the SDK's casing.
   * @returns each kept name singular and PascalCase, joined: `Account` for `accounts`.
   * @remarks
   * - Without `use_namespace_in_type_names: true` only the resource's own name is kept, as in
   *   Anthropic's `BatchCreateParams` for `messages.batches` (UNCONFIRMED, D38).
   * - `standalone_api: true` keeps only the resource's own name, even under
   *   `use_namespace_in_type_names: true`, for every target: Isaacus's TypeScript SDK writes
   *   `UniversalCreateParams` for the standalone `classifications.universal` (erratum 33-R3(3),
   *   ruling R16). UNCONFIRMED (D38): the config reference's Go example seems to say otherwise, so
   *   a later Go writer that differs applies its own rule through its naming hook (D46).
   */
  resolveTypePrefix(
    resourceNames: readonly string[],
    isStandalone: boolean,
    isNamespaced: boolean,
    casing: ICasingModel,
  ): string {
    const keptNames = isNamespaced && !isStandalone ? resourceNames : resourceNames.slice(-1);
    return keptNames
      .map((name) => this.toPascalCase(this.singularise(name, casing), casing))
      .join('');
  }

  /**
   * Names the params type of a method: `<Resource><Method>Params`.
   *
   * @param typePrefix - the resource's type prefix, from {@link resolveTypePrefix}.
   * @param methodName - the method's snake_case config name, for example `create`.
   * @param casing - the SDK's casing.
   * @returns for example `AccountCreateParams`.
   */
  resolveParamsTypeName(typePrefix: string, methodName: string, casing: ICasingModel): string {
    return `${typePrefix}${this.toPascalCase(methodName, casing)}Params`;
  }

  /**
   * Names the response type of a method whose response is not a model: `<Resource><Method>Response`.
   *
   * @param typePrefix - the resource's type prefix, from {@link resolveTypePrefix}.
   * @param methodName - the method's snake_case config name, for example `list`.
   * @param casing - the SDK's casing.
   * @returns for example `AccountListResponse`.
   */
  resolveResponseTypeName(typePrefix: string, methodName: string, casing: ICasingModel): string {
    return `${typePrefix}${this.toPascalCase(methodName, casing)}Response`;
  }

  /**
   * Names a type after a config name.
   *
   * @param configName - a snake_case (or kebab-case) name, for example `card_program` or `api_key`.
   * @param casing - the SDK's casing.
   * @returns the name in PascalCase: `CardProgram`, `APIKey`.
   */
  resolveTypeName(configName: string, casing: ICasingModel): string {
    return this.toPascalCase(configName, casing);
  }

  /**
   * Names a type after a schema title, re-casing every hump of a camelCase title as a word.
   *
   * @remarks
   * UNCONFIRMED (D38): the rule is inferred from the one editions example, `CustomerPOBox` to
   * `CustomerPoBox`. A capital run before a lower-case letter splits as the example shows, so a
   * plural initialism reads as `UR` + `Ls` (`URLs` gives `UrLs`, `iOS` gives `IOs`); no source shows
   * Stainless's choice for those. A test pins the current output, so a change is deliberate.
   *
   * @param title - a schema's `title`, for example `card payment` or `CustomerPOBox`.
   * @param casing - the SDK's casing.
   * @returns the name in PascalCase: `CardPayment`; `CustomerPOBox` is `CustomerPoBox`, as the
   *   `2026-02-23` edition's example shows (ruling M8).
   */
  resolveTitleName(title: string, casing: ICasingModel): string {
    const words = (title.match(humpPattern) ?? []).map((hump) => hump.toLowerCase());
    return this.toPascalCase(words.join(' '), casing);
  }

  /**
   * Names the alias of a paginated method's page: the item's name with its last word plural, then
   * the page class (F13): `ModelInfo` paged by `page` gives `ModelInfosPage`, and `DisputeV2` paged
   * by `cursor_page` gives `DisputeV2sCursorPage`.
   *
   * @param itemName - the PascalCase name of the item's type: a declared model's, or an inferred
   *   `<Method>Response`.
   * @param schemeName - the pagination scheme's config name, which names the page class.
   * @param casing - the SDK's casing, whose `{singular, plural}` overrides name a word's plural.
   * @returns the alias name.
   * @remarks
   * The last PascalCase word takes its override's plural; `Metadata` stays as it is; a word ending
   * in `s`, `x`, `z`, `ch` or `sh` takes `es`; a consonant and `y` becomes `ies` (UNCONFIRMED); any
   * other word takes `s`. Only the first three are observed in Stainless SDKs. The page class
   * follows the plural in three SDKs (Anthropic, Lithic, Cloudflare; R4: `SkillListResponsesPageCursor`,
   * `ModelInfosPage`, `DisputeV2sCursorPage`, `BGPPrefixesSinglePage`). OpenAI is an observed
   * exception: its aliases end in `Page` whatever the class (`BatchesPage = CursorPage<Batch>`,
   * `audit-logs.ts:38`); the cause is UNCONFIRMED and this method does not follow it.
   */
  resolvePageAliasName(itemName: string, schemeName: string, casing: ICasingModel): string {
    const lastWord = (itemName.match(humpPattern) ?? []).at(-1) ?? itemName;
    const stem = itemName.slice(0, itemName.length - lastWord.length);
    return `${stem}${this.pluralise(lastWord, casing)}${this.toPascalCase(schemeName, casing)}`;
  }

  /**
   * Lists the two resource families an inferred method type name must be free in (F7, M5c): its
   * resource's parent's family, which holds the resource beside its siblings, and its resource's
   * own family, which holds its methods beside its sub-resources.
   *
   * @param resourceKeyTokens - the method's resource's config key tokens, for example
   *   `['resources', 'beta', 'subresources', 'messages']`; an `x-stainless-method` method's are
   *   those of the resource it maps to.
   * @returns each family's key, its parent resource's dotted path (`beta`, then `beta.messages`),
   *   with `''` for the root, whose parent is the client. A method of `$client` itself has no
   *   resource of its own, so it is in the root family only.
   * @remarks
   * The family is stainlex's scope (M5c design §3): the smallest one whose names compile in a
   * TypeScript parent namespace and a Python types package, both of which re-export their direct
   * children's types. Numbering within a family is UNCONFIRMED (D38): no Stainless SDK shows it.
   */
  resolveTypeNameFamilies(resourceKeyTokens: readonly string[]): string[] {
    const resourceNames = resourceKeyTokens.filter((_token, index) => index % 2 === 1);
    if (resourceNames[0] === clientResourceName) {
      return [''];
    }
    return [resourceNames.slice(0, -1).join('.'), resourceNames.join('.')];
  }

  /**
   * Lists the class name of every resource in the config, by family: the class of a resource is in
   * the family of its parent (F7, M5c task 494), because a TypeScript parent namespace and a
   * Python types package export their direct children's classes.
   * This family scope is stainlex-own: UNCONFIRMED (D38).
   *
   * @param keyOrder - the config's key order, which lists the resources and their sub-resources.
   * @param casing - the SDK's casing, which cases each resource name as a class name.
   * @returns each family's class names, keyed as {@link resolveTypeNameFamilies} keys it: the
   *   parent resource's dotted path, `''` for the top-level resources. `$client` and `$shared` have
   *   no class. Every resource in the config is listed, whatever targets it is excluded from.
   */
  listResourceClassNames(
    keyOrder: IConfigKeyOrder,
    casing: ICasingModel,
  ): Map<string, Set<string>> {
    const classNames = new Map<string, Set<string>>();
    const addFamily = (keyTokens: readonly string[], familyKey: string): void => {
      const names = keyOrder
        .listChildNames(keyTokens)
        .filter((name) => !name.startsWith(reservedNamePrefix));
      classNames.set(familyKey, new Set(names.map((name) => this.toPascalCase(name, casing))));
      for (const name of names) {
        addFamily(
          [...keyTokens, name, 'subresources'],
          familyKey === '' ? name : `${familyKey}.${name}`,
        );
      }
    };
    addFamily(['resources'], '');
    return classNames;
  }

  /**
   * Tells whether an inferred type name is taken for a method: by a normalizer V2 shared type,
   * anywhere in the SDK, or by an inferred method type name in one of the method's families.
   *
   * @param name - the candidate name.
   * @param families - the method's families, from {@link resolveTypeNameFamilies}.
   * @param context - the build context, whose shared and claimed names are read.
   * @returns `true` when the name is taken.
   * @remarks
   * A declared model's name is not checked here: each caller reports that clash as
   * `Model/GeneratedNameClash` (Error) before numbering a name.
   */
  isInferredTypeNameTaken(
    name: string,
    families: readonly string[],
    context: ISdkModelBuildContext,
  ): boolean {
    return (
      context.sharedTypes?.typeNames.has(name) === true ||
      families.some((family) => context.claimedTypeNamesByFamily.get(family)?.has(name) === true)
    );
  }

  /** Makes one PascalCase word plural: its override's plural, else the English rule. */
  private pluralise(word: string, casing: ICasingModel): string {
    const plural = casing.overrides.find(({ singular }) => singular === word.toLowerCase())?.plural;
    if (plural !== undefined && plural !== null) {
      return this.toPascalCase(plural, casing);
    }
    if (word.toLowerCase() === uncountableWord) {
      return word;
    }
    if (esEndingPattern.test(word)) {
      return `${word}es`;
    }
    return consonantYPattern.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`;
  }

  /**
   * Cases a name in PascalCase: every word cased as a word.
   *
   * @param name - a snake_case name, for example `account_holders`.
   * @param casing - the SDK's casing.
   * @returns `AccountHolders`; `api_key` is `APIKey`.
   */
  toPascalCase(name: string, casing: ICasingModel): string {
    return this.splitTerms(name, casing)
      .map((term) => this.casePascalTerm(term, casing))
      .join('');
  }

  /**
   * Cases a name in camelCase: the first word lower-case, an initialism there included.
   *
   * @param name - a snake_case name, for example `account_id`.
   * @param casing - the SDK's casing.
   * @returns `accountID`; `api_key` is `apiKey`.
   */
  toCamelCase(name: string, casing: ICasingModel): string {
    const [first = '', ...rest] = this.splitTerms(name, casing);
    const firstTerm = this.findOverride(first, casing)?.camel ?? this.caseCamelTerm(first, casing);
    return [firstTerm, ...rest.map((term) => this.casePascalTerm(term, casing))].join('');
  }

  /**
   * Spells a name as spaced Capital Words, for prose.
   *
   * @param name - a snake_case name, for example `api_key`.
   * @param casing - the SDK's casing.
   * @returns `API Key`.
   */
  toCapitalWords(name: string, casing: ICasingModel): string {
    return this.splitTerms(name, casing)
      .flatMap((term) => {
        const capital = this.findOverride(term, casing)?.capital ?? null;
        return capital === null
          ? term.split(termWordJoiner).map((word) => this.casePascalTerm(word, casing))
          : [capital];
      })
      .join(' ');
  }

  /**
   * Cases a name in snake_case: lower-case words, a term spelled as its override's `snake` says.
   *
   * @param name - a name as the spec or the config writes it, for example `openApiURL`.
   * @param casing - the SDK's casing.
   * @returns `open_api_url`, or `openapi_url` when `custom_casings` gives `open_api` that spelling;
   *   empty for a name with no ASCII letter or digit.
   */
  toSnakeCase(name: string, casing: ICasingModel): string {
    return this.splitTerms(toPropertySnakeName(name), casing)
      .map((term) => this.findOverride(term, casing)?.snake ?? term)
      .join(termWordJoiner);
  }

  /**
   * Cases a term as the first word of a camelCase name: an initialism lower-case, a multi-word term
   * as its first word lower-case and the rest PascalCase (`fine_tune` gives `fineTune`).
   */
  private caseCamelTerm(term: string, casing: ICasingModel): string {
    const [first = '', ...rest] = term.split(termWordJoiner);
    const firstWord = casing.initialisms.includes(first.toLowerCase())
      ? first.toLowerCase()
      : `${first.charAt(0).toLowerCase()}${first.slice(1)}`;
    return [firstWord, ...rest.map((word) => this.casePascalTerm(word, casing))].join('');
  }

  /**
   * Splits a name into its terms: its words, with consecutive words that spell a multi-word
   * override term joined into that term.
   */
  private splitTerms(name: string, casing: ICasingModel): string[] {
    const words = name.split(wordSeparatorPattern).filter((word) => word !== '');
    const terms: string[] = [];
    for (let index = 0; index < words.length;) {
      const length = this.matchTermLength(words, index, casing);
      terms.push(
        length === 1
          ? (words[index] ?? '')
          : words
              .slice(index, index + length)
              .join(termWordJoiner)
              .toLowerCase(),
      );
      index += length;
    }
    return terms;
  }

  /** The number of words, from `index`, that the longest matching override term spans; at least 1. */
  private matchTermLength(words: readonly string[], index: number, casing: ICasingModel): number {
    const lowerWords = words.slice(index).map((word) => word.toLowerCase());
    return casing.overrides.reduce((longest, { word }) => {
      const termWords = word.split(termWordJoiner);
      const isMatch = termWords.every((termWord, offset) => lowerWords[offset] === termWord);
      return isMatch && termWords.length > longest ? termWords.length : longest;
    }, 1);
  }

  /** Cases one term for a PascalCase name, or a later word of a camelCase one. */
  private casePascalTerm(term: string, casing: ICasingModel): string {
    const override = this.findOverride(term, casing);
    const pascal = override?.pascal ?? null;
    if (pascal !== null) {
      return pascal;
    }
    if (term.includes(termWordJoiner)) {
      return term
        .split(termWordJoiner)
        .map((word) => this.casePascalTerm(word, casing))
        .join('');
    }
    const lowerCased = term.toLowerCase();
    if (casing.initialisms.includes(lowerCased)) {
      return lowerCased.toUpperCase();
    }
    return `${term.charAt(0).toUpperCase()}${term.slice(1)}`;
  }

  private findOverride(term: string, casing: ICasingModel): ICustomCasingModel | undefined {
    const lowerCased = term.toLowerCase();
    return casing.overrides.find(({ word }) => word === lowerCased);
  }

  /**
   * Makes the last word of a snake_case name singular: an override's plural word becomes its
   * singular word, otherwise the English rule applies.
   *
   * @param name - a snake_case name, for example `account_holders`.
   * @param casing - the SDK's casing, whose `{singular, plural}` overrides win.
   * @returns the name with its last word singular: `account_holder`.
   */
  singularise(name: string, casing: ICasingModel): string {
    const overridden = this.singulariseByOverride(name, casing);
    if (overridden !== null) {
      return overridden;
    }
    if (name.endsWith('ies')) {
      return `${name.slice(0, -'ies'.length)}y`;
    }
    if (esPluralPattern.test(name)) {
      return name.slice(0, -'es'.length);
    }
    if (name.endsWith('s') && !singularEndingPattern.test(name)) {
      return name.slice(0, -'s'.length);
    }
    return name;
  }

  /** Replaces a name's last word by its singular word when an override names it as a plural. */
  private singulariseByOverride(name: string, casing: ICasingModel): string | null {
    const lastWord = name.split(wordSeparatorPattern).at(-1)?.toLowerCase() ?? '';
    const singular = casing.overrides.find(({ plural }) => plural === lastWord)?.singular ?? null;
    return singular === null ? null : `${name.slice(0, -lastWord.length)}${singular}`;
  }

  /** Writes a `custom_casings` key as a lower-case snake_case term. */
  private toTermWord(term: string): string {
    return term
      .split(wordSeparatorPattern)
      .filter((word) => word !== '')
      .join(termWordJoiner)
      .toLowerCase();
  }

  /**
   * Reads one `custom_casings` entry into its overrides: none for an initialism flag alone, one for
   * a casing config or a plain string (the term's spelling, UNCONFIRMED: ruling T4a), and for a
   * `{singular, plural}` pair one for the term plus one per form word that differs from it. A form
   * whose word is the term lends the term its casings, under the entry's own.
   */
  private toOverrides(term: string, value: string | ICustomCasingConfig): ICustomCasingModel[] {
    if (typeof value === 'string') {
      return [{ ...this.toSpellings(term, {}), pascal: value, capital: value }];
    }
    const singular = this.toFormWord(term, value.singular);
    const plural = this.toFormWord(term, value.plural);
    const ownForm = this.findTermForm(term, value);
    const termOverride: ICustomCasingModel = {
      ...this.toSpellings(term, { ...ownForm, ...value }),
      singular,
      plural,
    };
    const { snake, pascal, capital, camel } = termOverride;
    const hasTermSpelling = [snake, pascal, capital, camel, singular, plural].some(
      (spelling) => spelling !== null,
    );
    return [
      ...(hasTermSpelling ? [termOverride] : []),
      ...this.toFormOverride(term, singular, value.singular),
      ...this.toFormOverride(term, plural, value.plural),
    ];
  }

  /** The form of a `{singular, plural}` entry whose word is the term itself, if either is. */
  private findTermForm(term: string, value: ICustomCasingConfig): ICasingConfig | undefined {
    if (this.toFormWord(term, value.singular) === term) {
      return value.singular;
    }
    if (this.toFormWord(term, value.plural) === term) {
      return value.plural;
    }
    return undefined;
  }

  /** The override of a form word that differs from its term, carrying that form's casings. */
  private toFormOverride(
    term: string,
    formWord: string | null,
    form: ICasingConfig | undefined,
  ): ICustomCasingModel[] {
    return formWord === null || formWord === term || form === undefined
      ? []
      : [this.toSpellings(formWord, form)];
  }

  /** The snake_case word of one form of a term: its own `snake`, else the term. */
  private toFormWord(term: string, form: ICasingConfig | undefined): string | null {
    return form === undefined ? null : this.toTermWord(form.snake ?? term);
  }

  /** Builds one override of a word from a casing config, without singular or plural. */
  private toSpellings(word: string, casings: ICasingConfig): ICustomCasingModel {
    return {
      word,
      snake: casings.snake ?? null,
      pascal: casings.pascal ?? null,
      capital: casings.capital ?? null,
      camel: casings.camel ?? null,
      singular: null,
      plural: null,
    };
  }
}

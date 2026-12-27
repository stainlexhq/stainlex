import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { ILanguageProfile } from '../ports/language-profile.port.js';

/**
 * Writes a derived value as source text through the profile's literal members, the way a README
 * example's JSON value is written (`MethodCallRenderService.toLiteral`), so a snippet's derived
 * values read like its README ones (F36, D173).
 */
export class TestValueLiteralService {
  /**
   * @param languageProfile - the target's profile, which writes scalars, `null`, lists and objects.
   */
  constructor(private readonly languageProfile: ILanguageProfile) {}

  /**
   * Writes a value.
   *
   * @param value - the value, already pruned (`TestValueOmissionService.pruneValue`).
   * @returns the source text, or `null` for a value with no literal form: a file, which the profile
   *   has no form for (UNCONFIRMED: Stainless's snippet form for an upload), or an omitted value,
   *   at any depth.
   */
  render(value: TestValue): string | null {
    switch (value.kind) {
      case TestValueKind.scalar:
        return value.value === null
          ? this.languageProfile.nullLiteral
          : this.languageProfile.toScalarLiteral(value.value);
      case TestValueKind.list:
        return this.renderAll(value.items, (itemSources) =>
          this.languageProfile.renderArrayLiteral(itemSources),
        );
      case TestValueKind.object:
        return this.renderAll(
          value.entries.map((entry) => entry.value),
          (valueSources) =>
            this.languageProfile.renderObjectLiteral(
              value.entries.map(({ wireName }, index) => ({
                name: wireName,
                valueSource: valueSources[index] ?? '',
                comment: null,
              })),
            ),
        );
      case TestValueKind.ambiguous:
        return this.render(value.value);
      case TestValueKind.file:
      case TestValueKind.omitted:
        return null;
    }
  }

  /**
   * Writes every value of a list or an object, then the whole from their texts.
   *
   * @param values - the values, in order.
   * @param combine - writes the whole from the values' texts.
   * @returns the whole, or `null` when any value has no literal form.
   */
  private renderAll(
    values: readonly TestValue[],
    combine: (sources: readonly string[]) => string,
  ): string | null {
    const sources = values.map((item) => this.render(item));
    return sources.every((source): source is string => source !== null) ? combine(sources) : null;
  }
}

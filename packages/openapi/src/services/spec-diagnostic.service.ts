import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
  type IDiagnosticLocation,
  type ISpecLocation,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

/**
 * Builds and records the diagnostics F1 raises, so each code is declared with its severity in one
 * place.
 *
 * @remarks
 * Two codes are raised at two severities. `OAS/NotValid` is an Error for a node with the wrong shape
 * and a Warning for a missing `info.version` alone (D28), each with its own method here.
 * `OAS/ReferenceNotFound` is an Error, and a Warning for a reference nothing generated reads (D240).
 */
export class SpecDiagnosticService {
  /**
   * Records a fatal finding and stops the run.
   *
   * @param collector - the run's collector.
   * @param location - where the finding points, or `null` for a finding about the whole file.
   * @param message - one sentence in the user's terms.
   * @throws PipelineStoppedException always, carrying the diagnostic it recorded.
   */
  raiseFatal(
    collector: DiagnosticCollector,
    location: ISpecLocation | null,
    message: string,
  ): never {
    const diagnostic = this.build(
      'OpenAPISpecFatalError',
      DiagnosticSeverity.fatal,
      location,
      message,
    );
    collector.add(diagnostic);
    throw new PipelineStoppedException(diagnostic);
  }

  /**
   * Records a mapping key that appears twice in the spec. The run carries on.
   *
   * @param collector - the run's collector.
   * @param location - the repeated key's second or later occurrence.
   * @param key - the repeated key.
   */
  reportDuplicateKey(collector: DiagnosticCollector, location: ISpecLocation, key: string): void {
    collector.add(
      this.build(
        'OAS/DuplicateKey',
        DiagnosticSeverity.error,
        location,
        `The key '${key}' appears more than once in the same mapping, so the last value would silently win.`,
      ),
    );
  }

  /**
   * Records a spec node that does not have the shape OpenAPI requires. The run carries on, so
   * every such node is reported in one pass.
   *
   * @param collector - the run's collector.
   * @param location - the offending node, or the nearest ancestor that has a position, and the
   *   transform that wrote it, if any.
   * @param message - what is wrong, in the user's terms.
   */
  reportNotValid(
    collector: DiagnosticCollector,
    location: IDiagnosticLocation,
    message: string,
  ): void {
    collector.add(this.buildLocated('OAS/NotValid', DiagnosticSeverity.error, location, message));
  }

  /**
   * Records a spec whose `info` has no `version`. The run carries on and the spec is used.
   *
   * @param collector - the run's collector.
   * @param location - the `info` node, and the transform that wrote it, if any.
   * @remarks
   * The one `OAS/NotValid` problem raised as a Warning (D28): OpenAPI requires `info.version`, but
   * Stainless builds real specs without it, so an unchanged Stainless spec must build here too.
   * Every other shape problem stays an Error through {@link reportNotValid}.
   */
  reportMissingInfoVersion(collector: DiagnosticCollector, location: IDiagnosticLocation): void {
    collector.add(
      this.buildLocated(
        'OAS/NotValid',
        DiagnosticSeverity.warning,
        location,
        "The spec is not valid OpenAPI at /info: must have required property 'version'. Stainless builds such a spec, so stainlex carries on.",
      ),
    );
  }

  /**
   * Records a `$ref` that cannot be resolved. The run carries on.
   *
   * @param collector - the run's collector.
   * @param location - the `$ref` key (its spec half `null` when it cannot be placed), and the
   *   transform that wrote it, if any (F5).
   * @param message - what the reference is and why it does not resolve.
   * @param severity - an Error, or a Warning when nothing generated reads the reference (D240).
   */
  reportReferenceNotFound(
    collector: DiagnosticCollector,
    location: IDiagnosticLocation,
    message: string,
    severity: DiagnosticSeverity.error | DiagnosticSeverity.warning = DiagnosticSeverity.error,
  ): void {
    collector.add(this.buildLocated('OAS/ReferenceNotFound', severity, location, message));
  }

  /**
   * Records a remote `$ref` that is not followed: `--allow-remote-refs` was not given, or the
   * document could not be fetched or parsed. The run carries on.
   *
   * @param collector - the run's collector.
   * @param location - the `$ref` key, or `null` when it cannot be placed.
   * @param message - the reference, its URL and why it is not followed.
   */
  reportExternalReference(
    collector: DiagnosticCollector,
    location: ISpecLocation | null,
    message: string,
  ): void {
    collector.add(
      this.build('Schema/ExternalReference', DiagnosticSeverity.error, location, message),
    );
  }

  /**
   * Records two definitions of one component name with different content. The run carries on
   * with the first definition.
   *
   * @param collector - the run's collector.
   * @param location - the `$ref` that brought in the second definition, or `null` when it cannot
   *   be placed.
   * @param message - the component and both of its locations.
   */
  reportConflictingComponent(
    collector: DiagnosticCollector,
    location: ISpecLocation | null,
    message: string,
  ): void {
    collector.add(
      this.build('OAS/ConflictingComponent', DiagnosticSeverity.error, location, message),
    );
  }

  /**
   * Records an operation that two combined root specs both define. The run carries on, so every
   * duplicate is reported, and the build stage then stops on the Fatal.
   *
   * @param collector - the run's collector.
   * @param location - the later root's operation.
   * @param message - the operation and both of its locations.
   */
  reportDuplicateOperation(
    collector: DiagnosticCollector,
    location: ISpecLocation | null,
    message: string,
  ): void {
    collector.add(
      this.build('OAS/DuplicateOperation', DiagnosticSeverity.fatal, location, message),
    );
  }

  /**
   * Records that a Swagger 2.0 spec was upgraded to OpenAPI 3.0 in memory. The run carries on.
   *
   * @param collector - the run's collector.
   * @param location - the `swagger` field, or `null` when it cannot be placed.
   */
  reportSwagger2Upgraded(collector: DiagnosticCollector, location: ISpecLocation | null): void {
    collector.add(
      this.build(
        'OAS/Swagger2Upgraded',
        DiagnosticSeverity.note,
        location,
        'The spec is Swagger 2.0, so stainlex upgraded it to OpenAPI 3.0 in memory. The file is not changed, and locations still point at it.',
      ),
    );
  }

  /**
   * Records a schema that uses `additionalProperties: {}`, which Stainless does not support. The
   * run carries on.
   *
   * @param collector - the run's collector.
   * @param location - the `additionalProperties` key, and the transform that wrote it, if any.
   */
  reportEmptyAdditionalProperties(
    collector: DiagnosticCollector,
    location: IDiagnosticLocation,
  ): void {
    collector.add(
      this.buildLocated(
        'Unsupported/EmptyAdditionalProperties',
        DiagnosticSeverity.warning,
        location,
        'The schema uses `additionalProperties: {}`, which Stainless does not support. Write `additionalProperties: true` to allow any extra property.',
      ),
    );
  }

  /**
   * Records a schema that uses `propertyNames`, which Stainless does not support. The run carries
   * on.
   *
   * @param collector - the run's collector.
   * @param location - the `propertyNames` key, and the transform that wrote it, if any.
   */
  reportPropertyNames(collector: DiagnosticCollector, location: IDiagnosticLocation): void {
    collector.add(
      this.buildLocated(
        'Unsupported/PropertyNames',
        DiagnosticSeverity.warning,
        location,
        'The schema uses `propertyNames`, which Stainless does not support, so stainlex does not apply it to generated SDKs.',
      ),
    );
  }

  /**
   * Records a `not` that is not the `{required: [...]}` form stainlex models, so it is not applied
   * to generated test values (T6). The run carries on.
   *
   * @param collector - the run's collector.
   * @param location - the `not` key, and the transform that wrote it, if any.
   */
  reportNotKeyword(collector: DiagnosticCollector, location: IDiagnosticLocation): void {
    collector.add(
      this.buildLocated(
        'Unsupported/NotKeyword',
        DiagnosticSeverity.warning,
        location,
        'The schema uses a `not` that is not `{required: [...]}`, so stainlex does not apply it to generated test values, which may then match it.',
      ),
    );
  }

  private build(
    code: string,
    severity: DiagnosticSeverity,
    location: ISpecLocation | null,
    message: string,
  ): IDiagnostic {
    return this.buildLocated(
      code,
      severity,
      { spec: location, config: null, surface: null },
      message,
    );
  }

  private buildLocated(
    code: string,
    severity: DiagnosticSeverity,
    location: IDiagnosticLocation,
    message: string,
  ): IDiagnostic {
    return { code, severity, message, location, target: null, fix: null };
  }
}

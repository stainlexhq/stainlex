// The Go target's naming subpath, `@stainlex/target-go/naming` (M8 task 711, D170): the Go names,
// module path and surface rules a dependent target (the CLI, F30) reuses so the code it writes
// against the Go SDK names what the Go writer wrote. `tools/check-file-placement.mjs` lets any target
// import a `@stainlex/target-<name>/naming` subpath and no other part of another target.
export {
  defaultGoToolchain,
  goSdkDirectoryName,
} from './constants/go-conformance-driver.constant.js';
export { listCredentialNames } from './constants/go-credential-names.constant.js';
export { goModuleRequirements, goModuleSums } from './constants/go-module-requirements.constant.js';
export { goAutoPagingSuffix } from './constants/go-pagination.constant.js';
export { renderGoSkipLine } from './constants/go-skip-line.constant.js';
export { goStreamingMethodSuffix, isStreamOnly } from './constants/go-streaming.constant.js';
export { toGoStringLiteral } from './constants/go-string-literal.constant.js';
export { defaultGoLanguageVersion, resolveGoClientName } from './constants/go-target.constant.js';
export { findRawBody } from './constants/go-raw-content.constant.js';
export {
  isStreamSwitch,
  listPathArguments,
  listPathFields,
  toSurfaceParamsArgumentName,
} from './constants/go-written-scope.constant.js';
export { GoSurface } from './enums/go-surface.enum.js';
export { UnfilledTemplateSlotException } from './exceptions/unfilled-template-slot.exception.js';
export type { IGoCredentialNames } from './interfaces/i-go-credential-names.js';
export type { IGoModuleRequirement } from './interfaces/i-go-module-requirement.js';
export type { IGoModuleSum } from './interfaces/i-go-module-sum.js';
export type { IGoNamingContext } from './interfaces/i-go-naming-context.js';
export { GoNamingService } from './services/go-naming.service.js';
export { GoSourceService } from './services/go-source.service.js';
export { GoLanguageProfile } from './services/go.language-profile.js';
export { ModulePathService } from './services/module-path.service.js';
export { resolveGoSeedEnvironment } from './services/go-seed-environment.function.js';
export { SurfaceSelectionService } from './services/surface-selection.service.js';

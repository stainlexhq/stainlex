import type { ISpeakeasyKeyReason } from '../interfaces/i-speakeasy-key-reason.js';

/**
 * The `target` values of `workflow.yaml` (and the language blocks of `gen.yaml`) that map to a
 * stainlex target (from Speakeasy §2 "Maps directly"). Any other value, such as `java`, is reported
 * as having no stainlex target.
 */
export const speakeasyTargetNames: readonly string[] = [
  'python',
  'typescript',
  'go',
  'cli',
  'terraform',
];

/** The language blocks of a `gen.yaml` that belong to targets stainlex has no writer for. */
export const speakeasyOtherLanguageBlocks: readonly string[] = [
  'csharp',
  'java',
  'php',
  'postman',
  'ruby',
  'swift',
  'unity',
];

/**
 * Why a `gen.yaml` key has no stainlex equivalent, by the key segment that decides it; the first
 * row whose segment is on the key path wins (from Speakeasy §2 "Cannot map").
 */
export const speakeasyKeyReasons: readonly ISpeakeasyKeyReason[] = [
  {
    segment: 'fixes',
    reason: 'an opt-in to a Speakeasy breaking change, with no meaning outside Speakeasy',
  },
  {
    segment: 'fixFlags',
    reason: 'an opt-in to a Speakeasy breaking change, with no meaning outside Speakeasy',
  },
  {
    segment: 'compileCommands',
    reason: 'a build hook of the Speakeasy pipeline',
  },
  {
    segment: 'additionalDependencies',
    reason: 'a build hook of the Speakeasy pipeline; a dependency you added belongs in custom code',
  },
  {
    segment: 'additionalScripts',
    reason: 'a build hook of the Speakeasy pipeline',
  },
  {
    segment: 'enableCustomCodeRegions',
    reason:
      'region markers in generated files; adoption treats region content as custom code, and no config is needed',
  },
  {
    segment: 'removeStutter',
    reason: 'command names follow resources in the stainlex CLI',
  },
  {
    segment: 'interactiveTheme',
    reason: 'command names follow resources in the stainlex CLI',
  },
];

/** The reason for a style key no row above names: Stainless and stainlex fix these shapes by edition. */
export const speakeasyStyleKeyReason =
  'a style key with no Stainless key, because Stainless and stainlex fix this shape by edition, not per key';

/**
 * The `generation` keys that are Speakeasy-maintained state or a vendor pin, reported as not
 * imported rather than as having no equivalent (from Speakeasy §2 "Cannot map").
 */
export const speakeasyNotImportedGenerationKeys: readonly string[] = ['persistentEdits'];

/** The fix of a Note that needs nothing from the user. */
export const nothingToDo = 'Nothing to do.';

import ts from 'typescript';

import {
  javaScriptBuiltInGlobals,
  runscopeShimGlobals,
} from '../constants/runscope-shim-globals.constant.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorStepScriptsConfig } from '../interfaces/i-monitor-step-scripts-config.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeScript } from '../interfaces/i-runscope-script.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { IScriptEntry } from '../interfaces/i-script-entry.js';
import type { IScriptScan } from '../interfaces/i-script-scan.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';

/** What an environment script's item says about where it runs. */
const environmentScriptNote =
  'Runscope runs an environment script once before the first step, and a pre-request or post-response script around every request; their order against step scripts could not be checked. Here the script is copied to the step it is mapped with.';

/** Whether an identifier is the name of an object or class member. */
const isMemberName = (node: ts.Identifier): boolean => {
  const { parent } = node;
  return (
    (ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  );
};

/** Whether an identifier names a property or a label rather than reading a variable. */
const isPropertyOrLabelName = (node: ts.Identifier): boolean => {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent)) {
    return parent.name === node;
  }
  if (ts.isBindingElement(parent)) {
    return parent.propertyName === node;
  }
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) {
    return parent.label === node;
  }
  return isMemberName(node);
};

/** Whether an identifier is the name a declaration introduces. */
const isDeclaredName = (node: ts.Identifier): boolean => {
  const { parent } = node;
  return (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent)) &&
    parent.name === node
  );
};

/** Maps a Runscope step's, or an environment's, scripts to check-file scripts (mapping page section 6). */
export class RunscopeScriptMapperService {
  /** @param itemBuilder - builds the items. */
  constructor(private readonly itemBuilder: ImportItemBuilderService) {}

  /**
   * Maps a step's `before_scripts` to `before` and its `scripts` to `after`. Every script yields an item: `withChanges`
   * for a copy that uses only the shim and vendored libraries (`exact`, decision U-5; `withChanges` with its action when an environment script's order is UNCONFIRMED), `manual` for one that cannot run here. When any is `manual`, nothing is written.
   *
   * @param step - the Runscope step.
   * @param site - the step's site.
   * @returns the scripts, or `null` when the step has none or one is `manual`, with every finding.
   */
  mapStepScripts(step: IRunscopeStep, site: IImportSite): IMappedValue<IMonitorStepScriptsConfig> {
    const before = this.toScriptEntries(step.before_scripts, site, 'before_scripts');
    const after = this.toScriptEntries(step.scripts, site, 'scripts');
    return this.combine(this.mapPhase(before, null), this.mapPhase(after, null));
  }

  /**
   * Normalises a step's script list: a plain string is the script text at its own index, a `{ value }` object's text
   * is at its `value`.
   */
  private toScriptEntries(
    scripts: ReadonlyArray<string | IRunscopeScript> | undefined,
    site: IImportSite,
    key: string,
  ): IScriptEntry[] {
    return (scripts ?? []).map((script, index) =>
      typeof script === 'string'
        ? { text: script, site: this.itemBuilder.child(site, key, index) }
        : { text: script.value, site: this.itemBuilder.child(site, key, index, 'value') },
    );
  }

  /**
   * Maps an environment's `script` and `pre_request_scripts` to `before` and `post_response_scripts` to `after`,
   * and reports `script_library` as `manual` (the importer cannot fetch uploaded code it was not given).
   *
   * @param environment - the Runscope environment.
   * @param site - the environment's site.
   * @returns the scripts, or `null` when the environment has none or one is `manual`, with every finding.
   */
  mapEnvironmentScripts(
    environment: IRunscopeEnvironment,
    site: IImportSite,
  ): IMappedValue<IMonitorStepScriptsConfig> {
    const initial: IScriptEntry[] =
      environment.script === undefined
        ? []
        : [{ text: environment.script, site: this.itemBuilder.child(site, 'script') }];
    const preRequest = (environment.pre_request_scripts ?? []).map((text, index) => ({
      text,
      site: this.itemBuilder.child(site, 'pre_request_scripts', index),
    }));
    const before = [...initial, ...preRequest];
    const after = (environment.post_response_scripts ?? []).map((text, index) => ({
      text,
      site: this.itemBuilder.child(site, 'post_response_scripts', index),
    }));
    const scripts = this.combine(
      this.mapPhase(before, environmentScriptNote),
      this.mapPhase(after, environmentScriptNote),
    );
    if (environment.script_library === undefined) {
      return scripts;
    }
    const library = this.itemBuilder.manual(
      this.itemBuilder.child(site, 'script_library'),
      'The environment has uploaded script libraries. The importer cannot fetch code it was not given.',
      'Copy the library code into the scripts that use it, or rewrite them without it.',
    );
    return { value: null, items: [...scripts.items, library] };
  }

  private combine(
    before: IMappedValue<string>,
    after: IMappedValue<string>,
  ): IMappedValue<IMonitorStepScriptsConfig> {
    const items = [...before.items, ...after.items];
    if (this.itemBuilder.hasManual(items)) {
      return { value: null, items };
    }
    const scripts: IMonitorStepScriptsConfig = {
      ...(before.value !== null && { before: before.value }),
      ...(after.value !== null && { after: after.value }),
    };
    return { value: Object.keys(scripts).length === 0 ? null : scripts, items };
  }

  /**
   * One phase's scripts as one source. A lone script is copied verbatim; several are each wrapped in a block, so a
   * `let` or `const` in one cannot collide with another's.
   */
  private mapPhase(entries: readonly IScriptEntry[], note: string | null): IMappedValue<string> {
    const items = entries.map((entry) => this.reportScript(entry, note));
    if (entries.length === 0 || this.itemBuilder.hasManual(items)) {
      return { value: null, items };
    }
    if (entries.length === 1) {
      return { value: entries[0]?.text ?? null, items };
    }
    const blocks = entries.map((entry) => ['{', entry.text, '}'].join('\n'));
    return { value: blocks.join('\n'), items };
  }

  private reportScript(entry: IScriptEntry, note: string | null): IImportItem {
    const scan = this.scan(entry.text);
    if (!scan.isParsed) {
      return this.itemBuilder.manual(
        entry.site,
        'The script is not valid JavaScript, so its globals cannot be checked.',
        'Fix the script by hand and add it to the check file.',
      );
    }
    const unsupported = scan.freeGlobals.filter(
      (name) => !runscopeShimGlobals.has(name) && !javaScriptBuiltInGlobals.has(name),
    );
    if (unsupported.length > 0) {
      return this.itemBuilder.manual(
        entry.site,
        `The script uses ${unsupported.map((name) => `"${name}"`).join(', ')}, which the sandbox does not provide.`,
        'Rewrite the script without them, or replace the step by hand.',
      );
    }
    if (note === null) {
      return this.itemBuilder.exact(entry.site, 'The script is copied verbatim.');
    }
    return this.itemBuilder.withChanges(entry.site, 'The script is copied verbatim.', note);
  }

  /**
   * Finds the names a script reads but does not declare. The script is parsed with TypeScript's parser; a name
   * counts as declared when any `var`, `let`, `const`, function, class, parameter or catch binding anywhere in the
   * script introduces it. This ignores scope, so a global shadowed in one function and used in another is missed.
   */
  private scan(text: string): IScriptScan {
    const { diagnostics } = ts.transpileModule(text, { reportDiagnostics: true });
    if ((diagnostics ?? []).length > 0) {
      return { isParsed: false, freeGlobals: [] };
    }
    const source = ts.createSourceFile(
      'script.js',
      text,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.JS,
    );
    const declared = new Set<string>();
    const used: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        if (isDeclaredName(node)) {
          declared.add(node.text);
        } else if (!isPropertyOrLabelName(node)) {
          used.push(node.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return {
      isParsed: true,
      freeGlobals: [...new Set(used.filter((name) => !declared.has(name)))],
    };
  }
}

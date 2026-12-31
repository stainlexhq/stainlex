import type { ImportItemKind } from '../enums/import-item-kind.enum.js';

/** The lists of an Instatus page that an import reads. */
export type InstatusListKind =
  | ImportItemKind.component
  | ImportItemKind.incident
  | ImportItemKind.maintenance
  | ImportItemKind.metric
  | ImportItemKind.notice
  | ImportItemKind.outage
  | ImportItemKind.template;

/** One list of an Instatus page (F50, task 1908). */
export interface IInstatusList {
  /** Under which it is noted how far the list is read. */
  kind: InstatusListKind;
  /** The version of the API that has it. */
  version: 'v1' | 'v2';
  /** What it is called in the address. */
  name: string;
  /** Whether the import goes on without it when the role of the key may not read it. */
  isOptional: boolean;
}

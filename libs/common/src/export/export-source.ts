import type { Type } from '@nestjs/common';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { CurrentUserData } from '../interfaces/current-user.interface';
import type {
  ExportColumnDef,
  ExportRow,
  ExportRowContext,
} from './export-contract';

export const EXPORT_SOURCES = Symbol('EXPORT_SOURCES');

// One exportable table of a service. `build` must be the SAME query the
// list endpoint runs (filters, search, own rules, sort) — the list endpoint
// adds paging to it, the export streams it. That is what makes an export
// show exactly what the table shows.
export interface ExportSource<
  Q extends object = object,
  E extends ObjectLiteral = ObjectLiteral,
> {
  // URL segment and export-service registry key, e.g. 'patients'
  readonly resource: string;
  // The list endpoint's query DTO (its validation applies to exports too)
  readonly queryDto: Type<Q>;
  // Every column an export may ask for; keys = the table's column keys
  readonly columns: readonly ExportColumnDef[];
  // The row id expression for "selected rows", e.g. 'patient.id'
  readonly idColumn: string;
  build(query: Q, viewer: CurrentUserData): SelectQueryBuilder<E>;
  // One entity → one row (keys from `columns`; extra keys are ignored)
  toRow(entity: E, ctx: ExportRowContext): ExportRow;
}

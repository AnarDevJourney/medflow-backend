// Contract between export-service and the services that own the data.
//
// export-service never reads another service's database. Each owning
// service exposes two internal routes per resource (InternalExportController):
//   POST /internal/exports/<resource>/count  → { count, columns }
//   POST /internal/exports/<resource>/rows   → NDJSON, one row per line,
//                                              ending with an END line
// Both take the same body: the list endpoint's own filters (so an export is
// exactly what the table shows), the row scope and the user.

// Which rows: the ticked ones, the page on screen, or every match
export const EXPORT_SCOPES = ['selected', 'page', 'all'] as const;
export type ExportScope = (typeof EXPORT_SCOPES)[number];

export const EXPORT_LOCALES = ['az', 'ru', 'en'] as const;
export type ExportLocaleCode = (typeof EXPORT_LOCALES)[number];

// What a source may need to build a row
export interface ExportRowContext {
  locale: ExportLocaleCode;
}

// How export-service writes a column. The owning service sends values as
// JSON: text/enum as strings, number/integer as numbers, money as a decimal
// string ('12.50', exact), date as 'YYYY-MM-DD' (clinic day), datetime as an
// ISO instant (shown in the clinic time zone), boolean as true/false.
export const EXPORT_COLUMN_TYPES = [
  'text',
  'enum',
  'number',
  'integer',
  'money',
  'date',
  'datetime',
  'boolean',
] as const;
export type ExportColumnType = (typeof EXPORT_COLUMN_TYPES)[number];

export interface ExportColumnDef {
  key: string;
  type: ExportColumnType;
}

export type ExportCell = string | number | boolean | null;
export type ExportRow = Record<string, ExportCell>;

export interface ExportCountResult {
  count: number;
  columns: ExportColumnDef[];
}

// The last NDJSON line of a complete rows stream. A stream that ends
// without it was cut (the owning service failed half-way) — export-service
// fails the export instead of delivering a short file.
export const EXPORT_END_KEY = '__end';
export interface ExportEndLine {
  [EXPORT_END_KEY]: true;
  rows: number;
}

// "Selected rows" sends ids; more than this is not a hand-made selection
export const EXPORT_MAX_IDS = 1000;

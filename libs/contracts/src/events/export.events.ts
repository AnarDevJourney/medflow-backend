// export.events — published by export-service. Aggregate EXPORT, key =
// export id. For the audit trail (who took which data out, how many rows)
// and the "your export is ready" notification. Never the filters' values
// (a search may be a patient's name) and never the object key or a URL.

export const ExportEvents = {
  EXPORT_COMPLETED: 'export.completed',
  EXPORT_FAILED: 'export.failed',
} as const;

// SYNC = streamed straight to the browser; JOB = built in the background
// and kept in storage until expiresAt
export type ExportModeName = 'SYNC' | 'JOB';

export interface ExportPayload {
  exportId: string;
  // 'patients', 'invoices', … (export-service registry key)
  resource: string;
  format: 'xlsx' | 'csv';
  mode: ExportModeName;
  // 'selected' | 'page' | 'all'
  scope: string;
  rows: number;
  columns: number;
  fileName: string;
  requestedBy: string;
  requestedByName: string;
}

export interface ExportCompletedPayload extends ExportPayload {
  sizeBytes: number;
  // JOB only: when the file is removed from storage
  expiresAt: string | null;
}

export interface ExportFailedPayload extends ExportPayload {
  // SOURCE_UNAVAILABLE | SOURCE_INTERRUPTED | STORAGE_ERROR | INTERNAL
  errorCode: string;
}

export interface ExportEventPayloads {
  [ExportEvents.EXPORT_COMPLETED]: ExportCompletedPayload;
  // Only background exports fail this way; a sync download fails in the browser
  [ExportEvents.EXPORT_FAILED]: ExportFailedPayload;
}

import type { ExportEventPayloads } from '@medflow/contracts';
import {
  actorName,
  HistoryEventType,
  HistoryTemplates,
  message,
} from './history-template';

type ExportEventType = Extract<HistoryEventType, keyof ExportEventPayloads>;

// export.events: the audit trail of data leaving the system — who, which
// table, how many rows, which format. Never the filters' values.
export const exportTemplates: HistoryTemplates<ExportEventType> = {
  'export.completed': (event) => {
    const p = event.payload;
    return {
      entityType: 'EXPORT',
      entityId: p.exportId,
      summary: `${actorName(event)} exported ${p.rows} rows of ${p.resource} (${p.format.toUpperCase()})`,
      message: message('export.completed', {
        actor: event.actor?.name ?? null,
        resource: p.resource,
        rows: String(p.rows),
        format: p.format.toUpperCase(),
      }),
      metadata: {
        resource: p.resource,
        format: p.format,
        mode: p.mode,
        scope: p.scope,
        rows: p.rows,
        columns: p.columns,
        sizeBytes: p.sizeBytes,
      },
    };
  },
  'export.failed': (event) => {
    const p = event.payload;
    return {
      entityType: 'EXPORT',
      entityId: p.exportId,
      summary: `Export of ${p.resource} for ${p.requestedByName} failed (${p.errorCode})`,
      message: message('export.failed', {
        actor: event.actor?.name ?? null,
        resource: p.resource,
        format: p.format.toUpperCase(),
      }),
      metadata: {
        resource: p.resource,
        format: p.format,
        scope: p.scope,
        errorCode: p.errorCode,
      },
    };
  },
};

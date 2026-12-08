import { Injectable } from '@nestjs/common';
import type { ExportColumnDef, ExportRow, ExportSource } from '@medflow/common';
import { ListHistoryQueryDto } from './dto/history-query.dto';
import { ActionHistory } from './entities/action-history.entity';
import { HistoryService } from './history.service';

// Export of the action history (audit trail): the same query as
// GET /history. The summary is the stored sentence (English): the
// translated one is built by the frontend from summaryKey + params.
// Event / entity / source / role codes go out as enums — the file shows
// them in the user's language from the labels the table sends.
@Injectable()
export class HistoryExportSource implements ExportSource<
  ListHistoryQueryDto,
  ActionHistory
> {
  readonly resource = 'history';
  readonly queryDto = ListHistoryQueryDto;
  readonly idColumn = 'h.id';
  readonly columns: readonly ExportColumnDef[] = [
    { key: 'occurredAt', type: 'datetime' },
    { key: 'actor', type: 'text' },
    { key: 'actorRole', type: 'enum' },
    { key: 'eventType', type: 'enum' },
    { key: 'summary', type: 'text' },
    { key: 'entityType', type: 'enum' },
    { key: 'source', type: 'enum' },
  ];

  constructor(private readonly history: HistoryService) {}

  build(query: ListHistoryQueryDto) {
    return this.history.listQuery(query);
  }

  toRow(h: ActionHistory): ExportRow {
    return {
      occurredAt: h.occurredAt.toISOString(),
      actor: h.actorName,
      actorRole: h.actorRole,
      eventType: h.eventType,
      summary: h.summary,
      entityType: h.entityType,
      source: h.source,
    };
  }
}

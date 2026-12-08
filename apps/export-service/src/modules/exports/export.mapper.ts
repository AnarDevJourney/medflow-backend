import type { ExportActorDto, CurrentUserData } from '@medflow/common';
import type { EventActor } from '@medflow/contracts';
import { ExportJob, ExportStatus } from './entities/export-job.entity';
import { fileStamp } from './writers/format';

export interface ExportJobResponse {
  id: string;
  resource: string;
  format: 'xlsx' | 'csv';
  scope: 'selected' | 'page' | 'all';
  status: ExportStatus;
  totalRows: number;
  processedRows: number;
  columns: number;
  fileName: string;
  sizeBytes: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string | null;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export const toExportResponse = (job: ExportJob): ExportJobResponse => ({
  id: job.id,
  resource: job.resource,
  format: job.format,
  scope: job.scope,
  status: job.status,
  totalRows: job.totalRows,
  processedRows: job.processedRows,
  columns: job.request.columns.length,
  fileName: job.fileName,
  sizeBytes: job.sizeBytes,
  errorCode: job.errorCode,
  errorMessage: job.errorMessage,
  createdAt: job.createdAt.toISOString(),
  startedAt: iso(job.startedAt),
  finishedAt: iso(job.finishedAt),
  expiresAt: iso(job.expiresAt),
});

// 'patients_2026-12-08_1430.xlsx' (clinic time)
export const exportFileName = (base: string, format: string): string =>
  `${base}_${fileStamp()}.${format}`;

export const toActor = (user: CurrentUserData): ExportActorDto => ({
  id: user.id,
  role: user.role,
  name: user.name,
  permissions: [...user.permissions],
});

export const toEventActor = (actor: ExportActorDto): EventActor => ({
  id: actor.id,
  name: actor.name,
  role: actor.role,
});

// Excel: ≤ 31 characters, none of : \ / ? * [ ]
export const sheetNameOf = (
  name: string | undefined,
  fallback: string,
): string => {
  const clean = (name ?? '')
    .replace(/[:\\/?*[\]]/g, ' ')
    .trim()
    .slice(0, 31);
  return clean || fallback.slice(0, 31);
};

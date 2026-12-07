import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CLINIC_TZ,
  resolveStatsRange,
  type StatsRangeQueryDto,
} from '@medflow/common';

// GET /files/stats (files.stats) — storage on the dashboard. Only files
// that are uploaded and not deleted count as "stored".
export interface FileStats {
  from: string;
  to: string;
  totals: {
    files: number;
    bytes: number;
    uploadedInPeriod: number;
    deletedInPeriod: number;
  };
  byCategory: { category: string; files: number; bytes: number }[];
  // pdf / image / word / excel / other, by MIME type
  byKind: { kind: string; files: number; bytes: number }[];
  daily: { date: string; files: number; bytes: number }[];
}

const KIND_SQL = `CASE
  WHEN mime_type = 'application/pdf' THEN 'pdf'
  WHEN mime_type LIKE 'image/%' THEN 'image'
  WHEN mime_type IN ('application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document') THEN 'word'
  WHEN mime_type IN ('application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv') THEN 'excel'
  ELSE 'other' END`;

@Injectable()
export class FileStatsService {
  constructor(private readonly dataSource: DataSource) {}

  async stats(query: StatsRangeQueryDto): Promise<FileStats> {
    const range = resolveStatsRange(query);
    const p = [range.start, range.end];
    const stored = `status = 'AVAILABLE' AND deleted_at IS NULL`;
    const q = <T>(sql: string, params: unknown[] = []) =>
      this.dataSource.query<T[]>(sql, params);

    const [[totals], categories, kinds, daily] = await Promise.all([
      q<{ files: number; bytes: string; uploaded: number; deleted: number }>(
        `SELECT count(*) FILTER (WHERE ${stored})::int AS files,
                coalesce(sum(size_bytes) FILTER (WHERE ${stored}), 0)::text AS bytes,
                count(*) FILTER (WHERE status = 'AVAILABLE' AND uploaded_at >= $1 AND uploaded_at < $2)::int AS uploaded,
                count(*) FILTER (WHERE deleted_at >= $1 AND deleted_at < $2)::int AS deleted
           FROM files`,
        p,
      ),
      q<{ category: string; files: number; bytes: string }>(
        `SELECT category::text, count(*)::int AS files, sum(size_bytes)::text AS bytes
           FROM files WHERE ${stored} GROUP BY 1 ORDER BY 3 DESC`,
      ),
      q<{ kind: string; files: number; bytes: string }>(
        `SELECT ${KIND_SQL} AS kind, count(*)::int AS files, sum(size_bytes)::text AS bytes
           FROM files WHERE ${stored} GROUP BY 1 ORDER BY 3 DESC`,
      ),
      q<{ day: string; files: number; bytes: string }>(
        `SELECT to_char(uploaded_at AT TIME ZONE '${CLINIC_TZ}', 'YYYY-MM-DD') AS day,
                count(*)::int AS files, sum(size_bytes)::text AS bytes
           FROM files WHERE status = 'AVAILABLE' AND uploaded_at >= $1 AND uploaded_at < $2
          GROUP BY 1`,
        p,
      ),
    ]);
    const dayOf = new Map(daily.map((d) => [d.day, d]));
    return {
      from: range.from,
      to: range.to,
      totals: {
        files: totals.files,
        bytes: Number(totals.bytes),
        uploadedInPeriod: totals.uploaded,
        deletedInPeriod: totals.deleted,
      },
      byCategory: categories.map((c) => ({ ...c, bytes: Number(c.bytes) })),
      byKind: kinds.map((k) => ({ ...k, bytes: Number(k.bytes) })),
      daily: range.days.map((date) => ({
        date,
        files: dayOf.get(date)?.files ?? 0,
        bytes: Number(dayOf.get(date)?.bytes ?? 0),
      })),
    };
  }
}
